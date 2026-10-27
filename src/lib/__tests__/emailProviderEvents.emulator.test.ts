import { createHash } from "node:crypto";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCampaignStats } from "../emailCampaign";
import { subscriberId } from "../newsletter";

vi.mock("server-only", () => ({}));
const enabled = /^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "");
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => {
  if (!enabled) throw new Error("Local emulator required");
  return getFirestore(getApps().find(app => app.name === "email-provider-events")
    ?? initializeApp({ projectId: "demo-nac-email-events" }, "email-provider-events"));
} }));

let db: FirebaseFirestore.Firestore;
let delivery: typeof import("../emailDelivery");
let metrics: typeof import("../emailCampaignMetrics");
let webhook: typeof import("../emailProviderWebhook");
const campaignId = "d57c1a30-67d4-4c49-a49a-e9b1d7b8d1a1";
const email = "subscriber@example.test", providerId = "provider-fixture";
const recipientId = createHash("sha256").update(email).digest("hex");
const recipientPath = `emailCampaigns/${campaignId}/recipients/${recipientId}`;
let emailId: string;
const eventPath = (id: string) => `emailProviderEvents/${createHash("sha256").update(id).digest("hex")}`;
const event = (type: string, patch: Record<string, unknown> = {}) => ({ type: `email.${type}`,
  created_at: new Date(Date.now() - 1000).toISOString(), data: { email_id: providerId }, ...patch });
const record = async () => (await db.doc(`emailDeliveries/${emailId}`).get()).data()!;
const stats = async () => (await db.doc(`emailCampaigns/${campaignId}`).get()).data()!.stats;
async function seed(patch: Record<string, unknown> = {}) {
  await db.doc(`subscribers/${subscriberId(email)}`).set({ email, locale: "es", status: "active", confirmedAt: Date.now() - 10_000 });
  await db.doc(`emailCampaigns/${campaignId}`).set({ status: "sending", buildComplete: true, stats: { ...emptyCampaignStats(), total: 1, queued: 1 } });
  await db.doc(recipientPath).set({ email, locale: "es", status: "pending", attempts: 0, error: null, providerId: null,
    sentAt: null, deliveredAt: null, openedAt: null, clickedAt: null, bouncedAt: null, unsubscribedAt: null });
  await db.doc(`emailDeliveries/${emailId}`).set({ orderId: null, to: email, subject: "Synthetic campaign", status: "sent", attempts: 1,
    providerId, sentAt: Date.now() - 5000, createdAt: Date.now() - 5000, updatedAt: Date.now(), error: null,
    campaignId, recipientId, newsletter: { kind: "marketing" }, automaticRetry: false,
    payload: { from: "test@example.test", to: email, subject: "Synthetic", html: "Synthetic", text: "Synthetic" }, ...patch });
  await metrics.updateCampaignRecipient(campaignId, recipientId, { status: "sent" });
}

beforeAll(async () => {
  if (!enabled) return;
  db = (await import("../firebase/admin")).adminDb();
  delivery = await import("../emailDelivery");
  metrics = await import("../emailCampaignMetrics");
  webhook = await import("../emailProviderWebhook");
  emailId = delivery.namedEmailId(undefined, `campaign:${campaignId}:${recipientId}`);
});
beforeEach(async () => {
  if (!enabled) return;
  for (const collection of await db.listCollections()) await db.recursiveDelete(collection);
  vi.clearAllMocks(); vi.stubEnv("RESEND_API_KEY", "synthetic-only");
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    if (!url.startsWith("https://api.resend.com/emails/") || options?.method === "POST") throw new Error("No real or simulated sends allowed in event audit");
    return new Response(JSON.stringify({ last_event: "sent" }));
  }));
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); if (db) await db.terminate(); });

describe.skipIf(!enabled)("adversarial provider events and campaign metrics", () => {
  it("retains an event received before providerId is saved and resolves it on a later pass", async () => {
    await seed({ providerId: null, status: "sending", sentAt: null });
    await webhook.recordEmailProviderEvent("early", event("delivered"));
    await webhook.processEmailProviderEvents();
    const inbox = (await db.doc(eventPath("early")).get()).data()!;
    expect(inbox.processedAt).toBeNull();
    expect(inbox.nextAttemptAt).toBeGreaterThan(Date.now());
    await db.doc(`emailDeliveries/${emailId}`).update({ providerId, status: "sent" });
    await db.doc(eventPath("early")).update({ nextAttemptAt: Date.now() - 1 });
    await webhook.processEmailProviderEvents();
    expect((await record()).status).toBe("delivered");
    expect(await stats()).toMatchObject({ total: 1, sent: 1, delivered: 1, queued: 0 });
    expect((await db.doc(eventPath("early")).get()).data()?.processedAt).toBeTruthy();
  }, 15_000);
  it("makes replayed IDs and concurrent processing idempotent", async () => {
    await seed();
    await Promise.all([webhook.recordEmailProviderEvent("same", event("delivered")), webhook.recordEmailProviderEvent("same", event("delivered"))]);
    expect((await db.collection("emailProviderEvents").get()).size).toBe(1);
    await Promise.all([webhook.processEmailProviderEvents(), webhook.processEmailProviderEvents()]);
    await webhook.recordEmailProviderEvent("same", event("sent"));
    await webhook.processEmailProviderEvents();
    expect((await record()).status).toBe("delivered");
    expect(await stats()).toMatchObject({ total: 1, sent: 1, delivered: 1, queued: 0 });
  }, 15_000);
  it("cannot erase observed delivery/open/click counts with a stale caller patch", async () => {
    await seed();
    const at = Date.now() - 1000;
    await delivery.applyEmailProviderEvent(emailId, "clicked", at, providerId);
    await delivery.applyEmailProviderEvent(emailId, "opened", at - 100, providerId);
    await metrics.updateCampaignRecipient(campaignId, recipientId, { status: "sent", attempts: 1,
      providerId, sentAt: at - 500, deliveredAt: null, openedAt: null, clickedAt: null, bouncedAt: null });
    const row = (await db.doc(recipientPath).get()).data()!;
    expect(row.status).toBe("delivered");
    expect(row.deliveredAt).toBe(at - 100);
    expect(row.openedAt).toBe(at - 100);
    expect(row.clickedAt).toBe(at);
    expect(await stats()).toMatchObject({ total: 1, queued: 0, sent: 1, delivered: 1, opened: 1, clicked: 1 });
  }, 15_000);
  it("keeps a concurrent bounce permanent when an older provider poll finishes afterwards", async () => {
    await seed();
    let finish!: (response: Response) => void, started!: () => void;
    const waiting = new Promise<Response>(resolve => { finish = resolve; });
    const entered = new Promise<void>(resolve => { started = resolve; });
    vi.mocked(fetch).mockImplementationOnce(async () => { started(); return waiting; });
    const poll = delivery.refreshEmailStatus(emailId);
    await entered;
    await delivery.applyEmailProviderEvent(emailId, "bounced", Date.now() - 500, providerId);
    finish(new Response(JSON.stringify({ last_event: "delivered" })));
    await poll;
    await metrics.updateCampaignRecipient(campaignId, recipientId, { status: "sent", deliveredAt: null, bouncedAt: null, retryPending: true });
    expect(await record()).toMatchObject({ status: "failed", permanentFailure: true, automaticRetry: false });
    expect((await db.doc(`subscribers/${subscriberId(email)}`).get()).data()).toMatchObject({ status: "suppressed", suppressionReason: "bounced" });
    expect((await db.doc(recipientPath).get()).data()).toMatchObject({ status: "failed", retryPending: false });
    expect(await stats()).toMatchObject({ failed: 1, queued: 0 });
    expect(await delivery.dispatchEmail(emailId)).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  }, 15_000);
  it("preserves complaint suppression when a replayed bounce arrives later", async () => {
    await seed();
    await delivery.applyEmailProviderEvent(emailId, "complained", Date.now() - 1000, providerId);
    await delivery.applyEmailProviderEvent(emailId, "bounced", Date.now() - 2000, providerId);
    await delivery.applyEmailProviderEvent(emailId, "sent", Date.now() - 3000, providerId);
    expect(await record()).toMatchObject({ status: "failed", permanentFailure: true });
    expect((await db.doc(`subscribers/${subscriberId(email)}`).get()).data()).toMatchObject({ status: "suppressed", suppressionReason: "complained" });
    expect(await stats()).toMatchObject({ failed: 1, queued: 0, sent: 1 });
  }, 15_000);
  it("never trusts recipient addresses in an event over the matched provider ID", async () => {
    await seed();
    const other = "innocent@example.test";
    await db.doc(`subscribers/${subscriberId(other)}`).set({ email: other, status: "active" });
    await webhook.recordEmailProviderEvent("spoofed-recipient", event("bounced", { data: { email_id: providerId, to: [other] } }));
    await webhook.processEmailProviderEvents();
    expect((await db.doc(`subscribers/${subscriberId(other)}`).get()).data()?.status).toBe("active");
    expect((await db.doc(`subscribers/${subscriberId(email)}`).get()).data()?.status).toBe("suppressed");
    expect(await delivery.applyEmailProviderEvent(emailId, "opened", Date.now(), "different-provider-id")).toBe(false);
    expect((await record()).openedAt).toBeUndefined();
  }, 15_000);
  it("does not let an unmatched due event starve a following matched event", async () => {
    await seed();
    await webhook.recordEmailProviderEvent("unmatched", event("delivered", { data: { email_id: "other-provider" } }));
    await webhook.recordEmailProviderEvent("matched", event("delivered"));
    await db.doc(eventPath("unmatched")).update({ nextAttemptAt: Date.now() - 2000 });
    await db.doc(eventPath("matched")).update({ nextAttemptAt: Date.now() - 1000 });
    await webhook.processEmailProviderEvents(1);
    expect((await record()).status).toBe("sent");
    await webhook.processEmailProviderEvents(1);
    expect((await record()).status).toBe("delivered");
    expect((await db.doc(eventPath("unmatched")).get()).data()?.nextAttemptAt).toBeGreaterThan(Date.now());
  }, 15_000);
  it("rejects invalid event metadata and removes expired inbox records without changing deliveries", async () => {
    await seed();
    await webhook.recordEmailProviderEvent("unknown", event("not-supported"));
    await webhook.recordEmailProviderEvent("path", event("delivered", { data: { email_id: "../other" } }));
    await webhook.recordEmailProviderEvent("future", event("delivered", { created_at: new Date(Date.now() + 600_000).toISOString() }));
    expect((await db.collection("emailProviderEvents").get()).empty).toBe(true);
    await webhook.recordEmailProviderEvent("expired", event("sent"));
    await db.doc(eventPath("expired")).update({ nextAttemptAt: 0, expiresAt: new Date(Date.now() - 1) });
    await webhook.processEmailProviderEvents();
    expect((await db.doc(eventPath("expired")).get()).exists).toBe(false);
    expect((await record()).status).toBe("sent");
    expect(fetch).not.toHaveBeenCalled();
  }, 15_000);
});
