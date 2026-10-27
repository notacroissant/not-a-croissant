import "server-only";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebase/admin";
import { emptyCampaignStats, validCampaignId, type CampaignRecipient, type CampaignStats } from "./emailCampaign";
import { emailRetryAllowed } from "./emailDeliveryPolicy";
import type { StoredEmail } from "./emailDelivery";

export function recipientMetrics(row: Partial<CampaignRecipient>): CampaignStats {
  const n = emptyCampaignStats();
  n.total = 1;
  n.queued = Number(!!row.retryPending || ["pending", "queued", "sending"].includes(row.status || "pending"));
  n.sent = Number(!!row.sentAt || !!row.providerId);
  n.delivered = Number(!!row.deliveredAt);
  n.opened = Number(!!row.openedAt);
  n.clicked = Number(!!row.clickedAt);
  n.failed = Number(row.status === "failed");
  n.unknown = Number(row.status === "unknown");
  n.suppressed = Number(row.status === "suppressed" || row.status === "disabled");
  n.unsubscribed = Number(!!row.unsubscribedAt);
  return n;
}

/** Counters and the recipient change together. Replayed observations add zero. */
export async function updateCampaignRecipient(campaignId: string, recipientId: string, patch: Partial<CampaignRecipient>) {
  if (!validCampaignId(campaignId) || !/^[a-f0-9]{64}$/.test(recipientId)) return;
  const db = adminDb(), campaign = db.doc(`emailCampaigns/${campaignId}`), recipient = campaign.collection("recipients").doc(recipientId);
  await db.runTransaction(async tx => {
    const [c, r] = await Promise.all([tx.get(campaign), tx.get(recipient)]);
    if (!c.exists || !r.exists) return;
    const previous = r.data() as CampaignRecipient;
    const effective = { ...patch };
    if ("status" in patch || "providerId" in patch) {
      // Read the canonical delivery in the SAME transaction, not a stale caller snapshot.
      const id = createHash("sha256").update(JSON.stringify([null, { event: `campaign:${campaignId}:${recipientId}` }])).digest("hex");
      const stored = (await tx.get(db.doc(`emailDeliveries/${id}`))).data() as StoredEmail | undefined;
      if (stored) Object.assign(effective, { status: stored.status, attempts: stored.attempts, error: stored.error,
        providerId: stored.providerId ?? null, sentAt: stored.sentAt ?? null, deliveredAt: stored.deliveredAt ?? null,
        openedAt: stored.openedAt ?? null, clickedAt: stored.clickedAt ?? null, bouncedAt: stored.bouncedAt ?? null,
        retryPending: !!stored.automaticRetry && emailRetryAllowed(stored) });
    }
    for (const key of ["sentAt", "deliveredAt", "openedAt", "clickedAt", "bouncedAt", "unsubscribedAt"] as const) {
      if (previous[key]) effective[key] = effective[key] ? Math.min(previous[key], effective[key]) : previous[key];
    }
    const next = { ...previous, ...effective };
    const before = recipientMetrics(previous), after = recipientMetrics(next);
    const delta: Record<string, unknown> = {};
    for (const key of Object.keys(before) as (keyof CampaignStats)[]) if (after[key] !== before[key]) delta[`stats.${key}`] = FieldValue.increment(after[key] - before[key]);
    tx.update(recipient, { ...effective, updatedAt: Date.now() });
    if (Object.keys(delta).length) tx.update(campaign, delta);
  });
}

/** Signed unsubscribe events are produced atomically with the subscriber's opt-out. */
export async function applyCampaignUnsubscribes(limit = 100) {
  const db = adminDb();
  const events = await db.collection("newsletterUnsubscribeEvents").orderBy("createdAt").limit(limit).get();
  let applied = 0;
  for (const event of events.docs) {
    const data = event.data();
    if (validCampaignId(data.campaignId) && /^[a-f0-9]{64}$/.test(String(data.emailHash))) {
      await updateCampaignRecipient(data.campaignId, data.emailHash, { unsubscribedAt: data.createdAt });
    }
    // A crash before deleting replays the same timestamp and adds zero.
    await event.ref.delete(); applied++;
  }
  return applied;
}
