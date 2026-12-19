import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const enabled = /^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "");
const buyer = { uid: "customer-1", email: "buyer@example.test", emailVerified: true, disabled: false };
const DAY = 86400000;
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!enabled) throw new Error("Local emulator required");
    return getFirestore(getApps().find(app => app.name === "cart-reminder")
      ?? initializeApp({ projectId: "demo-nac-cart-reminder" }, "cart-reminder"));
  },
  adminAuth: () => ({ getUser: async () => buyer }),
  verifyBearer: async (header: string) => header ? { uid: buyer.uid, email: buyer.email, email_verified: header === "Bearer verified" } : null,
}));
let db: FirebaseFirestore.Firestore;
let api: typeof import("@/app/api/cart-reminder/route");
let worker: typeof import("../emailCampaignServer");
let guard: typeof import("../cartReminderServer");
let delivery: typeof import("../emailDelivery");
const post = (token = "verified", consent = true) => api.POST(new Request("https://example.test/api/cart-reminder", {
  method: "POST", headers: { authorization: "Bearer " + token },
  body: JSON.stringify({ locale: "en", consent, email: "other@example.test", dueAt: 1 }),
}));
const rows = async () => (await db.collection("cartReminders").get()).docs;
async function due(age = DAY + 10_000) {
  expect(await (await post()).json()).toEqual({ available: true, checked: true });
  const requestedAt = Date.now() - age;
  await (await rows())[0].ref.update({ requestedAt, dueAt: requestedAt + DAY });
}
beforeAll(async () => {
  if (!enabled) return;
  db = (await import("../firebase/admin")).adminDb();
  api = await import("@/app/api/cart-reminder/route");
  worker = await import("../emailCampaignServer");
  guard = await import("../cartReminderServer");
  delivery = await import("../emailDelivery");
});
beforeEach(async () => {
  if (!enabled) return;
  for (const col of await db.listCollections()) await db.recursiveDelete(col);
  Object.assign(buyer, { email: "buyer@example.test", emailVerified: true, disabled: false });
  vi.stubEnv("RESEND_API_KEY", "synthetic-only");
  vi.stubEnv("RESEND_FROM", "notify@example.test");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.test");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id: "synthetic-only" })));
});
afterAll(async () => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); if (db) await db.terminate(); });

describe.skipIf(!enabled)("requested one-time cart reminders", () => {
  it("requires explicit consent and verified identity, ignores submitted addresses and timestamps", async () => {
    expect((await post("guest")).status).toBe(403);
    expect((await post("verified", false)).status).toBe(400);
    expect(await (await api.GET(new Request("https://example.test", { headers: { authorization: "Bearer verified" } }))).json()).toEqual({ available: true, checked: false });
    expect(await rows()).toHaveLength(0);
    await Promise.all([post(), post()]);
    const [row] = await rows();
    expect(row.get("dueAt") - row.get("requestedAt")).toBe(DAY);
    expect(JSON.stringify(row.data())).not.toContain("@");
    await worker.runEmailWorker();
    expect(await rows()).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
    await api.DELETE(new Request("https://example.test", { method: "DELETE", headers: { authorization: "Bearer verified" } }));
    expect(await rows()).toHaveLength(0);
  });
  it("sends once with opt-out and no newsletter enrollment, then caps a campaign", async () => {
    await due();
    await worker.runEmailWorker();
    await worker.runEmailWorker();
    expect(fetch).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(payload.to).toBe(buyer.email);
    expect(payload.headers["List-Unsubscribe"]).toContain("/api/unsubscribe");
    expect(payload.html).toContain("https://example.test/app/checkout");
    expect(payload.text).toContain("same browser");
    expect(await rows()).toHaveLength(0);
    expect((await db.collection("subscribers").get()).empty).toBe(true);
    expect(await guard.reserveCommercialDelivery(buyer.email.toUpperCase(), "other")).toBe(false);
    expect(await (await post()).json()).toEqual({ checked: false, available: false });
  });
  it.each(["order", "guest", "payment", "paused", "reopened", "closed", "unsubscribe", "bounce", "disabled", "changed", "unverified", "expired", "campaign"])("skips after %s", async reason => {
    await due(reason === "expired" ? 3 * DAY : undefined);
    if (reason === "order") await db.doc("orders/one").set({ userId: buyer.uid, paymentStatus: "pending", createdAt: Date.now() });
    if (reason === "guest") await db.doc("orders/one").set({ userId: "guest", customerEmail: " Buyer@Example.test ", createdAt: Date.now() });
    if (reason === "payment") await db.doc("orders/one").set({ userId: buyer.uid, paidAt: Date.now(), createdAt: Date.now() - 5 * DAY });
    if (reason === "paused") await db.doc("config/emails").set({ apagados: ["recordatorio-carrito"] });
    if (reason === "reopened") await db.doc("config/emails").set({ apagados: [], cartPausedAt: Date.now() });
    if (reason === "closed") await db.doc("config/store").set({ preordersOpen: false });
    if (["unsubscribe", "bounce"].includes(reason)) await db.doc("subscribers/buyer%40example.test").set({ email: buyer.email, status: reason === "bounce" ? "suppressed" : "unsubscribed" });
    if (reason === "disabled") buyer.disabled = true;
    if (reason === "changed") buyer.email = "changed@example.test";
    if (reason === "unverified") buyer.emailVerified = false;
    if (reason === "campaign") await db.doc("emailDeliveries/older").set({ to: buyer.email, status: "sent", sentAt: Date.now() - 29 * DAY, campaignId: "prior" });
    await worker.runEmailWorker();
    expect(fetch).not.toHaveBeenCalled();
    expect(await rows()).toHaveLength(0);
  });
  it("prevents a stale queued email after cancellation, even with a manual retry", async () => {
    await due();
    const row = (await rows())[0];
    await row.ref.delete();
    await delivery.sendTrackedEmail({ from: "sender@example.test", to: buyer.email, subject: "Cart", html: "Hi", text: "Hi",
      headers: { "List-Unsubscribe": "<https://example.test>" } }, { dedupeKey: "test-cart", newsletter: { kind: "marketing", cart: row.data() as import("../cartReminderServer").CartConsent } });
    await delivery.dispatchEmail(delivery.namedEmailId(undefined, "test-cart"));
    expect(fetch).not.toHaveBeenCalled();
  });
  it("serializes competing commercial sends, allows the same provider key, and expires after 30 days", async () => {
    const results = await Promise.all(["one", "two"].map(id => guard.reserveCommercialDelivery(buyer.email, id)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await guard.reserveCommercialDelivery(buyer.email, results[0] ? "one" : "two")).toBe(true);
    const slot = (await db.collection("commercialLimits").get()).docs[0];
    await slot.ref.update({ until: Date.now() - 1 });
    expect(await guard.reserveCommercialDelivery(buyer.email, "another")).toBe(true);
  });
});
