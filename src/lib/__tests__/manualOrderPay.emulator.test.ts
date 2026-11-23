import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
import type { Order } from "../types";
import { testManualLinkHash, testOrderLinkCookie, testOrderLinkKey } from "./orderLinkTestSupport";
vi.mock("@/lib/email", () => ({ sendOrderVerificationCode: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("manual-pay") }));
vi.mock("@/lib/push", () => ({ sendAdminPush: vi.fn(async () => {}) }));
const m = vi.hoisted(() => ({ create: vi.fn(), cancel: vi.fn(), next: 0 }));
vi.mock("@/lib/stripe", () => ({ stripe: { paymentIntents: { create: m.create, cancel: m.cancel } } }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
let db: FirebaseFirestore.Firestore, link: typeof import("../manualOrderLink"), pay: typeof import("@/app/api/manual-order-pay/route").POST, save: typeof import("@/app/api/manual-order-complete/route").POST;
const order = { id: "one", orderNum: "NOT-ONE", source: "manual", userId: "manual", status: 0,
  fulfillment: "pickup", customerName: "Test Customer", customerPhone: "2125550100", customerEmail: "test@example.test",
  paymentMethod: "zelle", paymentStatus: "pending", totalCents: 3500, cardFeeCents: 0, items: [] } as unknown as Order;
const req = (token: string, extra: Record<string, unknown>) => new Request("https://www.notacroissant.com/api/manual-order-pay", {
  method: "POST", headers: { Cookie: testOrderLinkCookie("manual", order, testManualLinkHash(token)), "Content-Type": "application/json", origin: "https://www.notacroissant.com" }, body: JSON.stringify({ orderId: "one", token, ...extra }),
});
const token = async () => new URL((await link.issueManualOrderLink("one")).url).hash.split(".")[1];
beforeAll(async () => {
  if (!enabled) return;
  db = emulatorDb("manual-pay"); link = await import("../manualOrderLink");
  ({ POST: pay } = await import("@/app/api/manual-order-pay/route")); ({ POST: save } = await import("@/app/api/manual-order-complete/route"));
});
beforeEach(async () => {
  if (!enabled) return;
  for (const name of ["orders", "manualOrderLinks", "rateLimits"]) await db.recursiveDelete(db.collection(name));
  await db.doc("orders/one").set(order); await db.doc("config/store").set({ cardFeePct: 3 });
  m.next = 0; vi.clearAllMocks();
  m.create.mockImplementation(async () => { const id = `pi_${++m.next}`; return { id, client_secret: `${id}_secret` }; });
  m.cancel.mockImplementation(async (id: string) => ({ id, status: "canceled" }));
});
describe.skipIf(!enabled)("private order phone and payment transactions", () => {
  beforeEach(() => vi.stubEnv("ORDER_LINK_VERIFICATION_SECRET", testOrderLinkKey));
  afterEach(() => vi.unstubAllEnvs());
  it("rejects blank or malformed phone details without changing the saved contact", async () => {
    const access = await token();
    for (const customerPhone of ["", " ", "abc", "123", undefined]) {
      expect((await save(req(access, { action: "save", customerName: "Changed", customerEmail: "", customerPhone }))).status).toBe(400);
    }
    expect((await db.doc("orders/one").get()).data()?.customerName).toBe("Test Customer");
    expect((await save(req(access, { action: "save", customerName: "Changed", customerEmail: "", customerPhone: "+34 612 345 678" }))).status).toBe(200);
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ customerPhone: "+34 612 345 678", customerEmail: order.customerEmail });
  });
  it("updates the same order and returns to Zelle with no card fee", async () => {
    const access = await token();
    const card = await pay(req(access, { method: "card" })); expect(card.status).toBe(200);
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ paymentMethod: "card", totalCents: 3605, paymentStatus: "pending" });
    expect((await pay(req(access, { method: "zelle" }))).status).toBe(200);
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ paymentMethod: "zelle", totalCents: 3500, cardFeeCents: 0, stripePaymentIntentId: null });
    expect((await db.collection("orders").get()).size).toBe(1);
  });
  it("rejects a receipt that arrives during payment preparation", async () => {
    const access = await token();
    m.create.mockImplementationOnce(async () => { await db.doc("orders/one").update({ zelleProofUrl: "receipt" }); return { id: "pi_receipt_race", client_secret: "unexposed" }; });
    expect((await pay(req(access, { method: "card" }))).status).toBe(409);
    expect(m.cancel).toHaveBeenCalledWith("pi_receipt_race");
    expect((await db.doc("orders/one").get()).data()?.paymentMethod).toBe("zelle");
  });
  it("checks grant revocation again before writing payment", async () => {
    const access = await token();
    m.create.mockImplementationOnce(async () => { await link.issueManualOrderLink("one", true); return { id: "pi_revoked", client_secret: "unexposed" }; });
    expect((await pay(req(access, { method: "card" }))).status).toBe(409);
    expect(m.cancel).toHaveBeenCalledWith("pi_revoked");
    expect((await db.doc("orders/one").get()).data()?.stripePaymentIntentId).toBeUndefined();
  });
  it("only exposes one payment for simultaneous requests", async () => {
    const access = await token();
    let release: () => void = () => {}; const gate = new Promise<void>(resolve => { release = resolve; });
    m.create.mockImplementation(async () => {
      const id = `pi_${++m.next}`; if (m.next === 2) release(); await gate; return { id, client_secret: `${id}_secret` };
    });
    const responses = await Promise.all([pay(req(access, { method: "card" })), pay(req(access, { method: "card" }))]);
    expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
    const success = await responses.find(r => r.status === 200)!.json();
    const current = (await db.doc("orders/one").get()).data()!;
    expect(success.clientSecret).toBe(`${current.stripePaymentIntentId}_secret`);
    expect(m.cancel).toHaveBeenCalledTimes(1); expect(m.cancel.mock.calls[0][0]).not.toBe(current.stripePaymentIntentId);
  });
});
