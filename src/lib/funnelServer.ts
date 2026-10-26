import "server-only";
import { FieldPath, FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebase/admin";
import { CONSENT_MAX_AGE, CONSENT_VERSION, validAnalyticsConsent, type AnalyticsConsent } from "./analyticsConsent";
import { ACTIVITY_WINDOW, SHOPPING_STEPS, type ShoppingStep, type ShoppingActivityReport, FUNNEL_STAGES, validFunnelId, MAX_CAMPAIGNS, type FunnelCampaign, type FunnelDevice, type FunnelReport, type FunnelSource, type FunnelStage, type FunnelWindow } from "./funnel";
import { buildFunnelReport, funnelDate, funnelRange, type FunnelDay } from "./funnelReport";
export { funnelDate } from "./funnelReport";

const DAY = 86_400_000;
const ATTRIBUTION_DAYS = 90;

/** A session contributes once to every reached stage, even under concurrent retries. */
export async function recordFunnelStage(id: string, stage: FunnelStage, meta?: { source: FunnelSource; device: FunnelDevice; consent: AnalyticsConsent; campaignId?: string; activity?: ShoppingStep }, now = Date.now()) {
  if (!validFunnelId(id)) return;
  const index = FUNNEL_STAGES.indexOf(stage);
  if (index < 0) return;
  const db = adminDb(), ref = db.doc(`websiteFunnelSessions/${id}`);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref), old = snap.data();
    // Only public browsing creates sessions. Pruned or unmeasured visits never
    // reappear as paid conversions without a corresponding denominator.
    if (!old && (!meta || index > 2)) return;
    if (old && (now - old.createdAt > ATTRIBUTION_DAYS * DAY || now < old.createdAt)) return;
    // Legacy sessions without an affirmative choice cannot gain new stages.
    if (old && (!validFunnelId(old.consentId) || old.consentVersion !== CONSENT_VERSION)) return;
    if (meta && !validAnalyticsConsent(meta.consent, now)) return;
    const consentId = old?.consentId ?? meta?.consent.id;
    if (!consentId || (meta && meta.consent.id !== consentId)) return;
    const consentRef = db.doc(`websiteAnalyticsConsents/${consentId}`);
    const consent = (await tx.get(consentRef)).data();
    if (consent?.revokedAt || (old && !consent)
      || (consent && (consent.version !== CONSENT_VERSION || now - consent.chosenAt >= CONSENT_MAX_AGE))) return;
    const previous = old?.stageIndex ?? -1;
    if (previous >= index) {
      if (meta?.activity) tx.set(ref, { activityStep: meta.activity, lastSeenAt: now }, { merge: true });
      return;
    }
    // Only administrator-created opaque campaign IDs are accepted. Attribution
    // stays fixed for this visit; later events cannot replace the first source.
    let campaignId: string | undefined = old?.campaignId, campaignSource: FunnelSource | undefined;
    if (!old && validFunnelId(meta?.campaignId)) {
      const campaign = (await tx.get(db.doc(`websiteCampaigns/${meta!.campaignId}`))).data() as FunnelCampaign | undefined;
      if (campaign) { campaignId = meta!.campaignId; campaignSource = campaign.source; }
    }
    if (!consent) tx.set(consentRef, {
      version: CONSENT_VERSION, chosenAt: meta!.consent.chosenAt, receivedAt: now,
      expiresAt: meta!.consent.chosenAt + CONSENT_MAX_AGE + 120 * DAY,
    });
    const source: FunnelSource = old?.source ?? campaignSource ?? meta!.source;
    const device: FunnelDevice = old?.device ?? meta!.device;
    const date: string = old?.cohortDate ?? funnelDate(now);
    const increments = Object.fromEntries(FUNNEL_STAGES.slice(previous + 1, index + 1).map(key => [key, FieldValue.increment(1)]));
    tx.set(ref, {
      ...(!old ? { createdAt: now, cohortDate: date, source, device, consentId, consentVersion: CONSENT_VERSION, expiresAt: now + 120 * DAY } : {}),
      ...(!old && campaignId ? { campaignId } : {}),
      stageIndex: index, updatedAt: now,
      ...(meta?.activity ? { activityStep: meta.activity, lastSeenAt: now } : {}),
    }, { merge: true });
    tx.set(db.doc(`websiteFunnelDays/${date}`), {
      counts: increments, sources: { [source]: increments }, devices: { [device]: increments }, updatedAt: now,
      ...(campaignId ? { campaigns: { [campaignId]: increments } } : {}),
    }, { merge: true });
  });
}

/** Withdrawal covers every tab/session and wins against visits already in flight. */
export async function revokeAnalyticsConsent(consentId: string, now = Date.now()) {
  if (!validFunnelId(consentId)) return;
  await adminDb().doc(`websiteAnalyticsConsents/${consentId}`).set({
    revokedAt: now, expiresAt: now + CONSENT_MAX_AGE + 120 * DAY,
  }, { merge: true });
}

/** Analytics cannot block checkout or payment reconciliation. Payment state is authoritative. */
export async function recordOrderFunnel(orderId: string, stage: "order" | "paid") {
  if (process.env.VERCEL_ENV !== "production") return;
  try {
    const db = adminDb(), row = (await db.doc(`orders/${orderId}`).get()).data();
    if (!row || !validFunnelId(row.funnelSessionId) || row.cancelledAt || row.source === "manual") return;
    if (stage === "paid" && (row.paymentStatus !== "paid" || row.stripeInvoiceSyncReview || !(row.totalCents > 0))) return;
    // Check again here in case a formerly anonymous browser belongs to staff.
    const profile = row.userId ? (await db.doc(`users/${row.userId}`).get()).data() : null;
    if (profile?.role !== "customer") return;
    await recordFunnelStage(row.funnelSessionId, stage);
  } catch { console.error("[analytics] order conversion unavailable"); }
}

export async function readFunnelReport(days: FunnelWindow, now = Date.now()): Promise<FunnelReport> {
  const range = funnelRange(days, now);
  const col = adminDb().collection("websiteFunnelDays");
  const [snapshot, first, campaigns] = await Promise.all([
    col.where(FieldPath.documentId(), ">=", range.previousFrom).where(FieldPath.documentId(), "<=", range.to).get(),
    col.orderBy(FieldPath.documentId()).limit(1).get(),
    adminDb().collection("websiteCampaigns").orderBy("createdAt", "desc").limit(MAX_CAMPAIGNS).get(),
  ]);
  return buildFunnelReport(days, now, snapshot.docs.map(doc => ({ ...doc.data(), date: doc.id }) as FunnelDay), first.docs[0]?.id ?? null,
    campaigns.docs.map(doc => { const c = doc.data() as FunnelCampaign; return { id: doc.id, name: c.name, source: c.source, landing: c.landing, createdAt: c.createdAt }; }));
}

/** Daily bounded maintenance; no expiry index or external analytics service needed. */
export async function expireFunnelSessions(now = Date.now()) {
  const db = adminDb(); let removed = 0;
  for (let page = 0; page < 10; page++) {
    const expired = await db.collection("websiteFunnelSessions").where("expiresAt", "<", now).limit(400).get();
    if (expired.empty) break;
    const batch = db.batch(); expired.docs.forEach(doc => batch.delete(doc.ref)); await batch.commit();
    removed += expired.size;
    if (expired.size < 400) break;
  }
  for (let page = 0; page < 10; page++) {
    const expired = await db.collection("websiteAnalyticsConsents").where("expiresAt", "<", now).limit(400).get();
    if (expired.empty) break;
    const batch = db.batch(); expired.docs.forEach(doc => batch.delete(doc.ref)); await batch.commit();
    if (expired.size < 400) break;
  }
  return removed;
}

/** Recent interaction, not a claim that a person is online. No customer identity is returned. */
export async function readShoppingActivity(now = Date.now()): Promise<ShoppingActivityReport> {
  const db = adminDb();
  const snap = await db.collection("websiteFunnelSessions").where("lastSeenAt", ">=", now - ACTIVITY_WINDOW)
    .orderBy("lastSeenAt", "desc").limit(101).get();
  const candidates = snap.docs.slice(0, 100).map(doc => ({ id: doc.id, ...doc.data() } as Record<string, unknown>));
  const ids = [...new Set(candidates.map(row => row.consentId).filter(validFunnelId))];
  const consents = ids.length ? await db.getAll(...ids.map(id => db.doc(`websiteAnalyticsConsents/${id}`))) : [];
  const allowed = new Set(consents.filter(doc => {
    const data = doc.data();
    return data && !data.revokedAt && data.version === CONSENT_VERSION
      && Number.isFinite(data.chosenAt) && now >= data.chosenAt && now - data.chosenAt < CONSENT_MAX_AGE;
  }).map(doc => doc.id));
  return { generatedAt: now, limited: snap.size > 100, sessions: candidates.flatMap(row => {
    if (!allowed.has(String(row.consentId)) || row.consentVersion !== CONSENT_VERSION
      || !SHOPPING_STEPS.includes(row.activityStep as ShoppingStep) || typeof row.lastSeenAt !== "number" || row.lastSeenAt > now) return [];
    return [{ id: String(row.id), step: row.activityStep as ShoppingStep, seenAt: row.lastSeenAt,
      source: row.source as FunnelSource, device: row.device as FunnelDevice }];
  }) };
}
