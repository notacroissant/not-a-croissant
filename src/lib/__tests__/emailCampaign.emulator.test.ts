import { randomUUID } from "node:crypto";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => { if (!enabled) throw new Error("Emulator required"); return getFirestore(getApps().find(a => a.name === "email-campaigns") ?? initializeApp({ projectId: "demo-nac-email-campaigns" }, "email-campaigns")); },
  adminAuth: () => ({}), adminEmails: () => ["owner@example.test"],
  verifyAdmin: async (header: string) => header === "Bearer admin" ? { uid: "admin", email: "owner@example.test" } : null,
}));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: async () => ({ ok: true }), tooManyRequests: () => new Response(null, { status: 429 }) }));
let db: FirebaseFirestore.Firestore;
let campaigns: typeof import("../emailCampaignServer"), delivery: typeof import("../emailDelivery"), newsletter: typeof import("../newsletterServer");
const actor = { uid: "admin", email: "owner@example.test" };
const content = { es: { subject: "Horneada NOT", message: "Tu medialuna", ctaLabel: "Pedir", ctaUrl: "https://www.notacroissant.com/app" }, en: { subject: "NOT fresh batch", message: "Your medialuna", ctaLabel: "Order now", ctaUrl: "https://www.notacroissant.com/app" } };
async function draft() { return campaigns.saveEmailCampaign({ id: randomUUID(), name: "Horneada de la semana", audience: "all", content }, actor); }
async function seed(email: string, status?: string, locale = "es", extra = {}) {
  await db.doc(`subscribers/${encodeURIComponent(email)}`).set({ email, locale, createdAt: Timestamp.fromMillis(Date.now() - 86_400_000), ...(status ? { status } : {}), ...extra });
}
async function start() { const c = await draft(); return campaigns.actOnEmailCampaign(c.id, { action: "start", expectedVersion: c.version }, actor); }
beforeAll(async () => { if (!enabled) return; db = (await import("../firebase/admin")).adminDb(); campaigns = await import("../emailCampaignServer"); delivery = await import("../emailDelivery"); newsletter = await import("../newsletterServer"); });
beforeEach(async () => {
  if (!enabled) return;
  for (const col of await db.listCollections()) await db.recursiveDelete(col);
  vi.clearAllMocks(); vi.stubEnv("RESEND_API_KEY", "test-key-never-live"); vi.stubEnv("RESEND_FROM", "NOT <test@example.test>"); vi.stubEnv("CRON_SECRET", "test-cron");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: randomUUID() }), { status: 200 })));
});
afterAll(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe.skipIf(!enabled)("campaigns preserve intent through failures", () => {
  it("recovers confirmation and welcome intents after a crash between consent and delivery creation", async () => {
    const intent = await newsletter.requestNewsletterSubscription("recover@example.test", "en");
    expect((await db.collection("emailDeliveries").get()).empty).toBe(true);
    await campaigns.runEmailWorker({ budgetMs: 25000 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await db.collection("newsletterLifecycle").get()).docs[0].data().status).toBe("enqueued");
    const token = new URL(intent!.url).searchParams.get("token")!;
    await newsletter.confirmNewsletterSubscription(token);
    await campaigns.runEmailWorker({ budgetMs: 25000 });
    expect(fetch).toHaveBeenCalledTimes(2);
    await campaigns.runEmailWorker({ budgetMs: 25000 });
    expect(fetch).toHaveBeenCalledTimes(2);
    const rows = (await db.collection("emailDeliveries").get()).docs.map(d => d.data());
    expect(rows.every(r => r.status === "sent" && r.newsletter.confirmationId)).toBe(true);
  });
  it("saving and listing never sends; stale edits and duplicate start cannot create a second send", async () => {
    const c = await draft(); await campaigns.listEmailCampaigns(); await campaigns.getEmailCampaign(c.id);
    expect(fetch).not.toHaveBeenCalled();
    await expect(campaigns.saveEmailCampaign({ ...c, expectedVersion: 0 }, actor)).rejects.toThrow("cambió");
    await campaigns.actOnEmailCampaign(c.id, { action: "start", expectedVersion: c.version }, actor);
    await expect(campaigns.actOnEmailCampaign(c.id, { action: "start", expectedVersion: c.version }, actor)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("sends legacy and confirmed subscribers in their language, excluding pending, suppressed and late joins", async () => {
    await seed("es@example.test"); await seed("en@example.test", "active", "en");
    await seed("pending@example.test", "pending"); await seed("off@example.test", "unsubscribed"); await seed("bounce@example.test", "suppressed");
    const c = await start(); await seed("late@example.test", "active", "es", { confirmedAt: Date.now() + 60_000 });
    await campaigns.runEmailWorker({ campaignId: c.id, budgetMs: 4000 });
    expect(fetch).toHaveBeenCalledTimes(2);
    const bodies = vi.mocked(fetch).mock.calls.map(call => JSON.parse(String(call[1]?.body)));
    expect(bodies.find(b => b.to === "en@example.test").subject).toBe("NOT fresh batch");
    expect(bodies.find(b => b.to === "en@example.test").html).toContain("Unsubscribe from these updates");
    expect(bodies.find(b => b.to === "es@example.test").html).toContain(`utm_campaign=${c.id}`);
    const report = await campaigns.getEmailCampaign(c.id); expect(report.stats).toMatchObject({ total: 2, sent: 2, queued: 0, delivered: 0 });
    await campaigns.runEmailWorker({ campaignId: c.id, budgetMs: 2500 }); expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("builds over 1,000 recipients across interrupted pages without truncation or duplicate rows", async () => {
    for (let offset = 0; offset < 1051; offset += 400) {
      const batch = db.batch();
      for (let n = offset; n < Math.min(offset + 400, 1051); n++) { const email = `person${String(n).padStart(4, "0")}@example.test`; batch.set(db.doc(`subscribers/${encodeURIComponent(email)}`), { email, locale: n % 2 ? "en" : "es", createdAt: Date.now() - 60_000 }); }
      await batch.commit();
    }
    const c = await start();
    for (let page = 0; page < 8; page++) await campaigns.prepareCampaignAudience(c.id);
    const report = await campaigns.getEmailCampaign(c.id);
    expect(report.campaign.buildComplete).toBe(true); expect(report.stats.total).toBe(1051);
    expect((await db.collection(`emailCampaigns/${c.id}/recipients`).count().get()).data().count).toBe(1051);
    expect(report.recipients).toHaveLength(30); expect(report.nextCursor).toBeTruthy(); expect(fetch).not.toHaveBeenCalled();
    await campaigns.prepareCampaignAudience(c.id); expect((await campaigns.getEmailCampaign(c.id)).stats.total).toBe(1051);
  }, 60_000);
  it("checks a new opt-out after the audience was frozen", async () => {
    await seed("leave@example.test", "active"); const c = await start(); await campaigns.prepareCampaignAudience(c.id);
    await newsletter.unsubscribeNewsletter("leave@example.test", "link");
    await campaigns.runEmailWorker({ campaignId: c.id, budgetMs: 2500 });
    expect(fetch).not.toHaveBeenCalled(); expect((await campaigns.getEmailCampaign(c.id)).stats).toMatchObject({ sent: 0, suppressed: 1 });
  });
  it("pauses before any send and resumes without changing the approved content", async () => {
    await seed("one@example.test"); const c = await start();
    const paused = await campaigns.actOnEmailCampaign(c.id, { action: "pause", expectedVersion: c.version }, actor);
    await campaigns.runEmailWorker({ campaignId: c.id, budgetMs: 2500 }); expect(fetch).not.toHaveBeenCalled();
    await expect(campaigns.saveEmailCampaign({ ...paused, expectedVersion: paused.version }, actor)).rejects.toThrow("borrador");
    await campaigns.actOnEmailCampaign(c.id, { action: "resume", expectedVersion: paused.version }, actor);
    await campaigns.runEmailWorker({ campaignId: c.id, budgetMs: 2500 }); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("keeps rate-limit failures in the queue and retries with the original provider key", async () => {
    await seed("one@example.test"); const c = await start();
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ name: "rate_limit_exceeded" }), { status: 429 }));
    await campaigns.runEmailWorker({ campaignId: c.id, budgetMs: 2500 });
    const first = (await db.collection("emailDeliveries").get()).docs[0];
    expect((await campaigns.getEmailCampaign(c.id)).campaign.status).toBe("sending");
    await first.ref.update({ nextAttemptAt: 0 });
    await campaigns.runEmailWorker({ campaignId: c.id, budgetMs: 2500 });
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls).toHaveLength(2); expect((calls[0][1]?.headers as Record<string, string>)["Idempotency-Key"]).toBe((calls[1][1]?.headers as Record<string, string>)["Idempotency-Key"]);
    expect((await campaigns.getEmailCampaign(c.id)).stats).toMatchObject({ sent: 1, queued: 0, failed: 0 });
  });
  it("moves old uncertain attempts to review and never replays them after the safe window", async () => {
    await seed("one@example.test"); const c = await start(); vi.mocked(fetch).mockRejectedValueOnce(new Error("lost connection"));
    await campaigns.runEmailWorker({ campaignId: c.id, budgetMs: 2500 });
    const first = (await db.collection("emailDeliveries").get()).docs[0]; await first.ref.update({ firstAttemptAt: Date.now() - 25 * 3_600_000, nextAttemptAt: 0 });
    await campaigns.runEmailWorker({ campaignId: c.id, budgetMs: 2500 });
    expect(fetch).toHaveBeenCalledTimes(1); const report = await campaigns.getEmailCampaign(c.id);
    expect(report.campaign.status).toBe("attention"); expect(report.stats).toMatchObject({ unknown: 1, queued: 0, sent: 0 });
  });
  it("cancelled campaigns cannot be restarted through an individual email retry", async () => {
    await seed("one@example.test"); const c = await start(); vi.mocked(fetch).mockResolvedValueOnce(new Response("{}", { status: 429 }));
    await campaigns.runEmailWorker({ campaignId: c.id, budgetMs: 2500 });
    const current = (await campaigns.getEmailCampaign(c.id)).campaign;
    await campaigns.actOnEmailCampaign(c.id, { action: "cancel", expectedVersion: current.version }, actor);
    const row = (await db.collection("emailDeliveries").get()).docs[0]; await row.ref.update({ nextAttemptAt: 0 });
    await delivery.dispatchEmail(row.id); expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("future campaigns do not prepare or send early", async () => {
    await seed("one@example.test"); const c = await draft();
    await campaigns.actOnEmailCampaign(c.id, { action: "schedule", expectedVersion: c.version, scheduledAt: Date.now() + 3_600_000 }, actor);
    await campaigns.runEmailWorker({ campaignId: c.id, budgetMs: 2500 });
    expect(fetch).not.toHaveBeenCalled(); expect((await campaigns.getEmailCampaign(c.id)).stats.total).toBe(0);
  });
  it("rejects a scheduled time without an explicit timezone", async () => {
    const c = await draft();
    await expect(campaigns.actOnEmailCampaign(c.id, { action: "schedule", expectedVersion: c.version, scheduledAt: "2027-01-15T10:30" }, actor)).rejects.toThrow("zona horaria");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("rejects anonymous, customer and editor access before listing private recipients or accepting a campaign", async () => {
    const api = await import("@/app/api/admin/email/campaigns/route");
    for (const role of ["", "customer", "editor"]) {
      expect((await api.GET(new Request("https://example.test/api/admin/email/campaigns", { headers: { Authorization: `Bearer ${role}` } }))).status).toBe(403);
      expect((await api.POST(new Request("https://example.test/api/admin/email/campaigns", { method: "POST", headers: { Authorization: `Bearer ${role}` }, body: "{}" }))).status).toBe(403);
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});
