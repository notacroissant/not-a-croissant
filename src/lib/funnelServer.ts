import "server-only";
import { FieldPath, FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebase/admin";
import { CONSENT_MAX_AGE, CONSENT_VERSION, validAnalyticsConsent, type AnalyticsConsent } from "./analyticsConsent";
import { FUNNEL_STAGES, validFunnelId, MAX_CAMPAIGNS, type FunnelCampaign, type FunnelDevice, type FunnelReport, type FunnelSource, type FunnelStage, type FunnelWindow } from "./funnel";
import { buildFunnelReport, funnelDate, funnelRange, type FunnelDay } from "./funnelReport";
export { funnelDate } from "./funnelReport";

const DAY = 86_400_000;
const ATTRIBUTION_DAYS = 90;

/** A session contributes once to every reached stage, even under concurrent retries. */
export async function recordFunnelStage(id: string, stage: FunnelStage, meta?: { source: FunnelSource; device: FunnelDevice; consent: AnalyticsConsent; campaignId?: string }, now = Date.now()) {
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
    if (previous >= index) return;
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
    }, { merge: true });
    tx.set(db.doc(`websiteFunnelDays/${date}`), {
      counts: increments, sources: { [source]: increments }, devices: { [device]: increments }, updatedAt: now,
      ...(campaignId ? { campaigns: { [campaignId]: increments } } : {}),
    }, { merge: true });
  });
}

/** Presence is only attached to an existing consented anonymous funnel session.
 * No cart contents, account details or payment state are stored here. */
export async function touchCheckoutPresence(id: string, consent: AnalyticsConsent, now = Date.now()) {
  if (!validFunnelId(id) || !validAnalyticsConsent(consent, now)) return;
  const db = adminDb(), ref = db.doc(`websiteFunnelSessions/${id}`);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref), old = snap.data();
    if (!old || old.stageIndex > 2 || old.consentId !== consent.id
      || old.consentVersion !== CONSENT_VERSION || !Number.isFinite(old.createdAt)
      || now - old.createdAt > ATTRIBUTION_DAYS * DAY || now < old.createdAt) return;
    const receipt = (await tx.get(db.doc(`websiteAnalyticsConsents/${consent.id}`))).data();
    if (!receipt || receipt.revokedAt || receipt.version !== CONSENT_VERSION
      || now - receipt.chosenAt >= CONSENT_MAX_AGE) return;
    tx.update(ref, { checkoutActiveAt: now });
  });
}

/** Bounded estimate of recent active checkout sessions, never customer identities. */
export async function readCheckoutPresence(now = Date.now()) {
  const db = adminDb(), cutoff = now - 120_000;
  const snap = await db.collection("websiteFunnelSessions")
    .where("checkoutActiveAt", ">=", cutoff).limit(150).get();
  const eligible = snap.docs.map(doc => doc.data()).filter(data =>
    data.stageIndex <= 2 && validFunnelId(data.consentId)
    && data.consentVersion === CONSENT_VERSION && data.checkoutActiveAt <= now);
  const ids = [...new Set(eligible.map(data => data.consentId as string))];
  const receipts = ids.length ? await db.getAll(...ids.map(id => db.doc(`websiteAnalyticsConsents/${id}`))) : [];
  const active = new Set(receipts.filter(snap => {
    const data = snap.data();
    return data && !data.revokedAt && data.version === CONSENT_VERSION
      && Number.isFinite(data.chosenAt) && now - data.chosenAt < CONSENT_MAX_AGE;
  }).map(snap => snap.id));
  return { count: eligible.filter(data => active.has(data.consentId)).length, sampledAt: now,
    limited: snap.size === 150 };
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
