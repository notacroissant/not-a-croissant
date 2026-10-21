import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => emulatorDb("checkout-presence"),
  verifyAdmin: async (header: string | null) => header === "Bearer admin" ? { uid: "admin" } : null,
  verifyBearer: async (header: string | null) => header === "Bearer staff" ? { uid: "staff" } : null,
}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const id = "12345678-1234-4567-89ab-123456789abc";
const consent = { id: "12345678-1234-4567-89ab-123456789abd", version: 1, chosenAt: Date.now() };
const meta = { source: "direct", device: "mobile", consent } as const;
const base = "https://www.notacroissant.com";
let db: FirebaseFirestore.Firestore, funnel: typeof import("../funnelServer");
let publicRoute: typeof import("@/app/api/analytics/funnel/route");
let adminRoute: typeof import("@/app/api/admin/analytics/live-checkouts/route");

beforeAll(async () => {
  if (!enabled) return;
  db = emulatorDb("checkout-presence");
  funnel = await import("../funnelServer");
  publicRoute = await import("@/app/api/analytics/funnel/route");
  adminRoute = await import("@/app/api/admin/analytics/live-checkouts/route");
});
beforeEach(async () => {
  if (!enabled) return;
  vi.stubEnv("VERCEL_ENV", "production"); vi.stubEnv("NEXT_PUBLIC_SITE_URL", base);
  for (const name of ["websiteFunnelDays", "websiteFunnelSessions", "websiteAnalyticsConsents", "rateLimits", "users"]) {
    await db.recursiveDelete(db.collection(name));
  }
});
afterEach(() => vi.unstubAllEnvs());

describe.skipIf(!enabled)("consented live checkout presence", () => {
  const post = (payload: object, headers: Record<string, string> = {}) =>
    new Request(`${base}/api/analytics/funnel`, {
      method: "POST", headers: { Origin: base, "Content-Type": "application/json", ...headers },
      body: JSON.stringify(payload),
    });
  it("counts an anonymous recent visit, does not store checkout content and expires idle activity", async () => {
    const now = Date.now();
    await funnel.recordFunnelStage(id, "visit", meta, now);
    expect((await funnel.readCheckoutPresence(now)).count).toBe(0);
    const payload = { action: "checkout_presence", id, consent, email: "must-not-store@example.com", cart: ["secret"] };
    expect((await publicRoute.POST(post(payload))).status).toBe(204);
    const data = (await db.doc(`websiteFunnelSessions/${id}`).get()).data();
    expect(data?.checkoutActiveAt).toBeGreaterThanOrEqual(now);
    expect(data).not.toHaveProperty("email"); expect(data).not.toHaveProperty("cart");
    expect((await funnel.readCheckoutPresence(Date.now())).count).toBe(1);
    expect((await funnel.readCheckoutPresence(Date.now() + 121_000)).count).toBe(0);
  });
  it("rejects false consent, staff, GPC, withdrawal and ordered sessions", async () => {
    await funnel.recordFunnelStage(id, "checkout", meta);
    await db.doc("users/staff").set({ role: "admin" });
    expect((await publicRoute.POST(post({ action: "checkout_presence", id, consent: { ...consent, id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } }))).status).toBe(204);
    expect((await publicRoute.POST(post({ action: "checkout_presence", id, consent }, { Authorization: "Bearer staff" }))).status).toBe(204);
    expect((await publicRoute.POST(post({ action: "checkout_presence", id, consent }, { "Sec-GPC": "1" }))).status).toBe(204);
    expect((await funnel.readCheckoutPresence()).count).toBe(0);
    await funnel.touchCheckoutPresence(id, consent);
    expect((await funnel.readCheckoutPresence()).count).toBe(1);
    await funnel.revokeAnalyticsConsent(consent.id);
    expect((await funnel.readCheckoutPresence()).count).toBe(0);
  });
  it("removes a checkout from active count once an order is created and protects admin reads", async () => {
    await funnel.recordFunnelStage(id, "checkout", meta);
    await funnel.touchCheckoutPresence(id, consent);
    const url = `${base}/api/admin/analytics/live-checkouts`;
    expect((await adminRoute.GET(new Request(url))).status).toBe(403);
    const response = await adminRoute.GET(new Request(url, { headers: { Authorization: "Bearer admin" } }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ count: 1, limited: false });
    await funnel.recordFunnelStage(id, "order");
    expect((await funnel.readCheckoutPresence()).count).toBe(0);
  });
});
