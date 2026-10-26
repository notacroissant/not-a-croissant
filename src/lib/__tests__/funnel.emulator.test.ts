import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => emulatorDb("funnel"),
  verifyBearer: async (header: string | null) => header === "Bearer staff" ? { uid: "staff" } : null,
  verifyAdmin: async (header: string | null) => header === "Bearer admin" ? { uid: "admin" } : null,
}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const id = "12345678-1234-4567-89ab-123456789abc", second = "12345678-1234-4567-89ab-123456789abd";
const consentId = "12345678-1234-4567-89ab-123456789abe";
const meta = { source: "instagram", device: "mobile", consent: { id: consentId, version: 1, chosenAt: Date.now() } } as const;
const base = "https://www.notacroissant.com";
let db: FirebaseFirestore.Firestore, funnel: typeof import("../funnelServer"), route: typeof import("@/app/api/analytics/funnel/route"), admin: typeof import("@/app/api/admin/analytics/funnel/route");
beforeAll(async () => {
  if (!enabled) return;
  db = emulatorDb("funnel"); funnel = await import("../funnelServer"); route = await import("@/app/api/analytics/funnel/route"); admin = await import("@/app/api/admin/analytics/funnel/route");
});
beforeEach(async () => {
  if (!enabled) return;
  vi.stubEnv("VERCEL_ENV", "production"); vi.stubEnv("NEXT_PUBLIC_SITE_URL", base);
  for (const name of ["websiteFunnelDays", "websiteFunnelSessions", "websiteAnalyticsConsents", "orders", "users", "rateLimits", "websiteCampaigns", "systemHealth"]) await db.recursiveDelete(db.collection(name));
});
afterEach(() => vi.unstubAllEnvs());
describe.skipIf(!enabled)("production conversion funnel", () => {
  it("deduplicates concurrent, reordered stages and keeps source/device totals aligned", async () => {
    await Promise.all([funnel.recordFunnelStage(id, "checkout", meta), funnel.recordFunnelStage(id, "visit", meta), funnel.recordFunnelStage(id, "checkout", meta)]);
    await Promise.all([funnel.recordFunnelStage(id, "paid"), funnel.recordFunnelStage(id, "paid"), funnel.recordFunnelStage(id, "order")]);
    const report = await funnel.readFunnelReport(7);
    expect(report.totals).toEqual({ visit: 1, cart: 1, checkout: 1, order: 1, paid: 1 });
    expect(report.sources).toEqual([{ source: "instagram", counts: report.totals }]);
    expect(report.devices[0].counts).toEqual(report.totals);
  });
  it("attributes delayed payments to the NY visit date across midnight and DST", async () => {
    const first = Date.parse("2026-11-01T03:59:59Z"), paid = Date.parse("2026-11-03T12:00:00Z");
    await funnel.recordFunnelStage(id, "visit", { ...meta, consent: { ...meta.consent, chosenAt: first } }, first);
    await funnel.recordFunnelStage(id, "paid", undefined, paid);
    const report = await funnel.readFunnelReport(7, paid);
    expect(report.from).toBe("2026-10-28"); expect(report.trackingSince).toBe("2026-10-31");
    expect(report.totals.paid).toBe(1);
    expect((await db.doc("websiteFunnelDays/2026-11-03").get()).exists).toBe(false);
    expect((await db.doc("websiteFunnelDays/2026-10-31").get()).data()?.counts.paid).toBe(1);
  });
  it("does not recreate missing or expired sessions when old orders pay", async () => {
    const start = Date.now() - 121 * 86400000;
    await funnel.recordFunnelStage(id, "visit", { ...meta, consent: { ...meta.consent, chosenAt: start } }, start);
    await funnel.recordFunnelStage(id, "paid");
    expect(await funnel.expireFunnelSessions()).toBe(1);
    await funnel.recordFunnelStage(id, "paid"); await funnel.recordFunnelStage(second, "order");
    expect((await db.collection("websiteFunnelSessions").get()).empty).toBe(true);
    expect((await db.doc(`websiteFunnelDays/${funnel.funnelDate(start)}`).get()).data()?.counts.paid).toBeUndefined();
  });
  it("counts only real confirmed customer payments; excludes pending, reviews, staff and free orders", async () => {
    await funnel.recordFunnelStage(id, "checkout", meta);
    await db.doc("users/customer").set({ role: "customer" });
    const order = db.doc("orders/one");
    await order.set({ userId: "customer", funnelSessionId: id, totalCents: 1500, paymentStatus: "pending" });
    await funnel.recordOrderFunnel("one", "order"); await funnel.recordOrderFunnel("one", "paid");
    expect((await funnel.readFunnelReport(7)).totals).toMatchObject({ order: 1, paid: 0 });
    for (const extra of [{ paymentStatus: "paid", totalCents: 0 }, { paymentStatus: "paid", totalCents: 1500, stripeInvoiceSyncReview: true }, { paymentStatus: "paid", cancelledAt: 1 }]) {
      await order.set({ userId: "customer", funnelSessionId: id, totalCents: 1500, ...extra }); await funnel.recordOrderFunnel("one", "paid");
    }
    await db.doc("users/customer").update({ role: "admin" });
    await order.set({ userId: "customer", funnelSessionId: id, totalCents: 1500, paymentStatus: "paid" }); await funnel.recordOrderFunnel("one", "paid");
    expect((await funnel.readFunnelReport(7)).totals.paid).toBe(0);
    await db.doc("users/customer").update({ role: "customer" });
    await Promise.all([funnel.recordOrderFunnel("one", "paid"), funnel.recordOrderFunnel("one", "paid")]);
    expect((await funnel.readFunnelReport(7)).totals.paid).toBe(1);
  });
  function request(stage: string, extra: Record<string, string> = {}, origin = base) {
    return new Request(`${base}/api/analytics/funnel`, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json", ...extra }, body: JSON.stringify({ id, stage, ...meta, email: "must-not-be-stored@example.com", url: "private-token" }) });
  }
  it("rejects client payment claims and cross-origin events; respects privacy, previews and staff", async () => {
    expect((await route.POST(request("paid"))).status).toBe(400);
    expect((await route.POST(request("visit", {}, "https://other.example"))).status).toBe(403);
    await route.POST(request("visit", { DNT: "1" })); await route.POST(request("visit", { "Sec-GPC": "1" }));
    vi.stubEnv("VERCEL_ENV", "preview"); await route.POST(request("visit")); vi.stubEnv("VERCEL_ENV", "production");
    await db.doc("users/staff").set({ role: "driver" }); await route.POST(request("visit", { Authorization: "Bearer staff" }));
    expect((await db.collection("websiteFunnelSessions").get()).empty).toBe(true);
    expect((await route.POST(request("visit"))).status).toBe(204);
    const saved = (await db.doc(`websiteFunnelSessions/${id}`).get()).data();
    expect(saved).not.toHaveProperty("email"); expect(saved).not.toHaveProperty("url");
  });
  it("requires affirmative consent and ignores legacy sessions", async () => {
    const req = new Request(`${base}/api/analytics/funnel`, { method: "POST", headers: { Origin: base }, body: JSON.stringify({ id, stage: "visit", source: "direct", device: "mobile" }) });
    expect((await route.POST(req)).status).toBe(204);
    expect((await db.collection("websiteFunnelSessions").get()).empty).toBe(true);
    await db.doc(`websiteFunnelSessions/${id}`).set({ createdAt: Date.now(), stageIndex: 0 });
    await funnel.recordFunnelStage(id, "paid");
    expect((await funnel.readFunnelReport(7)).totals.paid).toBe(0);
  });
  it("withdraws across sessions and blocks delayed payments and replayed visits", async () => {
    await funnel.recordFunnelStage(id, "checkout", meta);
    await funnel.recordFunnelStage(second, "visit", meta);
    const revoke = new Request(`${base}/api/analytics/funnel`, { method: "POST", headers: { Origin: base, DNT: "1" }, body: JSON.stringify({ action: "revoke", consentId }) });
    expect((await route.POST(revoke)).status).toBe(204);
    await Promise.all([funnel.recordFunnelStage(id, "paid"), funnel.recordFunnelStage(second, "cart", meta)]);
    expect((await funnel.readFunnelReport(7)).totals).toEqual({ visit: 2, cart: 1, checkout: 1, order: 0, paid: 0 });
    const fresh = "12345678-1234-4567-89ab-123456789abf";
    await funnel.recordFunnelStage(fresh, "visit", meta);
    expect((await db.doc(`websiteFunnelSessions/${fresh}`).get()).exists).toBe(false);
  });
  it("honors withdrawal before a queued first visit arrives, and prunes consent receipts", async () => {
    await funnel.revokeAnalyticsConsent(consentId);
    await funnel.recordFunnelStage(id, "visit", meta);
    expect((await db.collection("websiteFunnelSessions").get()).empty).toBe(true);
    await funnel.expireFunnelSessions(Date.now() + 301 * 86400000);
    expect((await db.collection("websiteAnalyticsConsents").get()).empty).toBe(true);
  });
  it("keeps reporting private and returns bounded, explicit empty periods", async () => {
    const req = (query: string, auth = "") => new Request(`${base}/api/admin/analytics/funnel?days=${query}`, { headers: { Authorization: auth } });
    expect((await admin.GET(req("30"))).status).toBe(403);
    expect((await admin.GET(req("9000", "Bearer admin"))).status).toBe(400);
    const result = await admin.GET(req("30", "Bearer admin")); expect(result.status).toBe(200); expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.json()).toMatchObject({ days: 30, trackingSince: null, totals: { visit: 0, paid: 0 } });
  });
});

const campaignId = "12345678-1234-4567-89ab-123456789ac0";
describe.skipIf(!enabled)("campaign attribution and administration", () => {
  it("deduplicates all campaign stages, fixes source at the first visit, and respects withdrawal", async () => {
    await db.doc(`websiteCampaigns/${campaignId}`).set({ id: campaignId, name: "QR · mostrador", source: "qr", landing: "/app", createdAt: Date.now() });
    await Promise.all([funnel.recordFunnelStage(id, "visit", { ...meta, campaignId }), funnel.recordFunnelStage(id, "checkout", { ...meta, campaignId })]);
    await Promise.all([funnel.recordFunnelStage(id, "paid"), funnel.recordFunnelStage(id, "paid")]);
    const report = await funnel.readFunnelReport(1);
    expect(report.totals).toEqual({ visit: 1, cart: 1, checkout: 1, order: 1, paid: 1 });
    expect(report.campaigns[0].counts).toEqual(report.totals); expect(report.sources[0].source).toBe("qr");
    await funnel.recordFunnelStage(second, "visit", { ...meta, campaignId });
    await funnel.revokeAnalyticsConsent(consentId); await funnel.recordFunnelStage(second, "paid");
    expect((await funnel.readFunnelReport(1)).campaigns[0].counts).toMatchObject({ visit: 2, paid: 1 });
  });
  it("ignores unknown ids and cannot reattribute an existing session on a later event", async () => {
    await funnel.recordFunnelStage(id, "visit", { ...meta, campaignId });
    expect((await db.doc(`websiteFunnelSessions/${id}`).get()).data()).not.toHaveProperty("campaignId");
    await db.doc(`websiteCampaigns/${campaignId}`).set({ id: campaignId, name: "QR", source: "qr", landing: "/app", createdAt: Date.now() });
    await funnel.recordFunnelStage(id, "checkout", { ...meta, campaignId });
    expect((await funnel.readFunnelReport(1)).campaigns[0].counts.visit).toBe(0);
    expect((await funnel.readFunnelReport(1)).sources[0].source).toBe("instagram");
  });
  it("allows only admins to create safe links, atomically caps their number, and limits requests", async () => {
    const campaigns = await import("@/app/api/admin/analytics/campaigns/route");
    const req = (value: unknown, auth = "Bearer admin") => new Request(`${base}/api/admin/analytics/campaigns`, { method: "POST", headers: { Authorization: auth }, body: JSON.stringify(value) });
    const input = { name: "Instagram · bio", source: "instagram", landing: "/app" };
    expect((await campaigns.POST(req(input, ""))).status).toBe(403);
    expect((await campaigns.POST(req(input, "Bearer staff"))).status).toBe(403);
    expect((await campaigns.POST(req({ ...input, landing: "https://evil.example" }))).status).toBe(400);
    expect((await db.collection("websiteCampaigns").get()).size).toBe(0);
    await db.doc("systemHealth/websiteCampaigns").set({ count: 99 });
    const replies = await Promise.all([campaigns.POST(req(input)), campaigns.POST(req(input))]);
    expect(replies.map(r => r.status).sort()).toEqual([201, 409]);
    const data = await replies.find(r => r.status === 201)!.json();
    expect(new URL(data.url).origin).toBe(base); expect(new URL(data.url).searchParams.get("utm_campaign")).toBe(data.campaign.id);
    expect(data.url).not.toContain("bio");
    expect((await db.collection("websiteCampaigns").get()).size).toBe(1);
    await db.doc("rateLimits/analytics-campaign:admin").set({ count: 10, windowStart: Date.now() });
    expect((await campaigns.POST(req(input))).status).toBe(429);
  });
});

describe.skipIf(!enabled)("recent anonymous shopping activity", () => {
  it("refreshes an existing stage, supports backward navigation, and does not inflate conversion", async () => {
    const now = Date.now();
    await funnel.recordFunnelStage(id, "checkout", { ...meta, activity: "details" }, now);
    await funnel.recordFunnelStage(id, "checkout", { ...meta, activity: "payment" }, now + 15_000);
    await funnel.recordFunnelStage(id, "cart", { ...meta, activity: "cart" }, now + 30_000);
    const live = await funnel.readShoppingActivity(now + 30_000);
    expect(live.sessions).toEqual([{ id, step: "cart", seenAt: now + 30_000, source: "instagram", device: "mobile" }]);
    expect((await funnel.readFunnelReport(1, now + 30_000)).totals).toEqual({ visit: 1, cart: 1, checkout: 1, order: 0, paid: 0 });
    expect((await funnel.readShoppingActivity(now + 330_001)).sessions).toEqual([]);
  });
  it("removes revoked sessions, blocks late heartbeats and never treats webhook time as shopper activity", async () => {
    const now = Date.now();
    await funnel.recordFunnelStage(id, "checkout", { ...meta, activity: "details" }, now);
    await funnel.recordFunnelStage(id, "paid", undefined, now + 10_000);
    expect((await funnel.readShoppingActivity(now + 10_000)).sessions[0].seenAt).toBe(now);
    await funnel.revokeAnalyticsConsent(consentId, now + 11_000);
    await funnel.recordFunnelStage(id, "checkout", { ...meta, activity: "payment" }, now + 15_000);
    expect((await funnel.readShoppingActivity(now + 15_000)).sessions).toEqual([]);
    expect((await db.doc(`websiteFunnelSessions/${id}`).get()).data()?.lastSeenAt).toBe(now);
  });
  it("keeps activity admin-only and rejects arbitrary client stages", async () => {
    const activity = await import("@/app/api/admin/analytics/activity/route");
    for (const authorization of ["", "Bearer staff"]) {
      expect((await activity.GET(new Request(`${base}/api/admin/analytics/activity`, { headers: { authorization } }))).status).toBe(403);
    }
    const response = await activity.GET(new Request(`${base}/api/admin/analytics/activity`, { headers: { authorization: "Bearer admin" } }));
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    for (const activity of ["paid", "someone@example.com", "<script>"]) {
      const response = await route.POST(new Request(`${base}/api/analytics/funnel`, { method: "POST", headers: { Origin: base }, body: JSON.stringify({ id, stage: "checkout", ...meta, activity }) }));
      expect(response.status).toBe(400);
    }
    expect((await db.collection("websiteFunnelSessions").get()).empty).toBe(true);
  });
});
