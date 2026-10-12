import "server-only";
import { FieldPath, FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebase/admin";
import { CONSENT_MAX_AGE, CONSENT_VERSION, validAnalyticsConsent, type AnalyticsConsent } from "./analyticsConsent";
import { emptyFunnel, FUNNEL_SOURCES, FUNNEL_STAGES, validFunnelId, type FunnelCounts, type FunnelDevice, type FunnelReport, type FunnelSource, type FunnelStage } from "./funnel";

const DAY = 86_400_000;
const ATTRIBUTION_DAYS = 90;
export function funnelDate(now = Date.now()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** A session contributes once to every reached stage, even under concurrent retries. */
export async function recordFunnelStage(id: string, stage: FunnelStage, meta?: { source: FunnelSource; device: FunnelDevice; consent: AnalyticsConsent }, now = Date.now()) {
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
    if (!consent) tx.set(consentRef, {
      version: CONSENT_VERSION, chosenAt: meta!.consent.chosenAt, receivedAt: now,
      expiresAt: meta!.consent.chosenAt + CONSENT_MAX_AGE + 120 * DAY,
    });
    const source: FunnelSource = old?.source ?? meta!.source;
    const device: FunnelDevice = old?.device ?? meta!.device;
    const date: string = old?.cohortDate ?? funnelDate(now);
    const increments = Object.fromEntries(FUNNEL_STAGES.slice(previous + 1, index + 1).map(key => [key, FieldValue.increment(1)]));
    tx.set(ref, {
      ...(!old ? { createdAt: now, cohortDate: date, source, device, consentId, consentVersion: CONSENT_VERSION, expiresAt: now + 120 * DAY } : {}),
      stageIndex: index, updatedAt: now,
    }, { merge: true });
    tx.set(db.doc(`websiteFunnelDays/${date}`), {
      counts: increments, sources: { [source]: increments }, devices: { [device]: increments }, updatedAt: now,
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

export async function readFunnelReport(days: 7 | 30 | 90, now = Date.now()): Promise<FunnelReport> {
  const to = funnelDate(now);
  // Subtract calendar dates, not NY local hours, so DST does not shift a day.
  const from = new Date(Date.parse(`${to}T12:00:00Z`) - (days - 1) * DAY).toISOString().slice(0, 10);
  const col = adminDb().collection("websiteFunnelDays");
  const [range, first] = await Promise.all([
    col.where(FieldPath.documentId(), ">=", from).where(FieldPath.documentId(), "<=", to).get(),
    col.orderBy(FieldPath.documentId()).limit(1).get(),
  ]);
  const totals = emptyFunnel(), sources = FUNNEL_SOURCES.map(source => ({ source, counts: emptyFunnel() }));
  const devices = (["mobile", "desktop"] as const).map(device => ({ device, counts: emptyFunnel() }));
  function add(target: FunnelCounts, data: Partial<FunnelCounts> | undefined) {
    for (const key of FUNNEL_STAGES) target[key] += Number(data?.[key]) || 0;
  }
  for (const doc of range.docs) {
    const row = doc.data(); add(totals, row.counts);
    for (const item of sources) add(item.counts, row.sources?.[item.source]);
    for (const item of devices) add(item.counts, row.devices?.[item.device]);
  }
  return { days, from, to, trackingSince: first.docs[0]?.id ?? null, totals, sources: sources.filter(s => s.counts.visit > 0), devices };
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
