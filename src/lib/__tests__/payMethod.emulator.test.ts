import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const stripeMock = vi.hoisted(() => ({ create: vi.fn(), cancel: vi.fn(), retrieve: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Emulator required");
    return getFirestore(getApps().find(a => a.name === "pay-method-test") ?? initializeApp({ projectId: "demo-nac-pay-method" }, "pay-method-test"));
  },
  verifyBearer: async () => ({ uid: "customer" }),
}));
vi.mock("@/lib/stripe", () => ({ stripe: { paymentIntents: stripeMock } }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "local", rateLimit: async () => ({ ok: true }), tooManyRequests: () => new Response("Limited", { status: 429 }) }));
let db: FirebaseFirestore.Firestore;
let post: typeof import("@/app/api/orders/pay/route").POST;
beforeAll(async () => {
  if (!enabled) return;
  db = (await import("../firebase/admin")).adminDb();
  ({ POST: post } = await import("@/app/api/orders/pay/route"));
});
beforeEach(async () => {
  if (!enabled) return;
  vi.resetAllMocks();
  stripeMock.create.mockResolvedValue({ id: "pi_new", client_secret: "test-secret" });
  stripeMock.cancel.mockImplementation(async (id: string) => ({ id, status: "canceled" }));
  stripeMock.retrieve.mockRejectedValue(new Error("Unexpected payment intent lookup"));
  await db.doc("config/store").set({ cardFeePct: 3 });
  await db.doc("orders/one").set({ userId: "customer", orderNum: "TEST-1", paymentStatus: "pending", paymentMethod: "zelle", fulfillment: "pickup", totalCents: 3000, cardFeeCents: 0 });
});
const pay = (method: string) => post(new Request("http://test/api/orders/pay", { method: "POST", body: JSON.stringify({ orderId: "one", method }) }));
describe.skipIf(!enabled)("payment method authoritative totals", () => {
  it("returns exactly the amount persisted and sent to Stripe when changing methods", async () => {
    const card = await pay("card");
    expect(card.status).toBe(200);
    expect(await card.json()).toMatchObject({ totalCents: 3090, cardFeeCents: 90, clientSecret: "test-secret" });
    expect(stripeMock.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 3090 }));
    expect(stripeMock.create.mock.calls[0][0]).not.toHaveProperty("receipt_email");
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ totalCents: 3090, cardFeeCents: 90 });
    const zelle = await pay("zelle");
    expect(zelle.status).toBe(200);
    expect(await zelle.json()).toMatchObject({ totalCents: 3000, cardFeeCents: 0 });
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ totalCents: 3000, cardFeeCents: 0, paymentMethod: "zelle" });
    const again = await pay("card");
    expect(await again.json()).toMatchObject({ totalCents: 3090, cardFeeCents: 90 });
  });

  it("does not add the surcharge again when replacing an unpaid card intent", async () => {
    await db.doc("orders/one").update({ totalCents: 3090, cardFeeCents: 90, paymentMethod: "card", stripePaymentIntentId: "pi_old" });
    expect(await (await pay("card")).json()).toMatchObject({ totalCents: 3090, cardFeeCents: 90 });
    expect(stripeMock.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 3090 }));
    expect(stripeMock.create.mock.calls[0][0]).not.toHaveProperty("receipt_email");
  });

  it("can create a fresh payment after an earlier edit already canceled its intent", async () => {
    await db.doc("orders/one").update({ totalCents: 3090, cardFeeCents: 90, paymentMethod: "card", stripePaymentIntentId: "pi_old" });
    stripeMock.cancel.mockRejectedValue(new Error("Payment intent is already canceled"));
    stripeMock.retrieve.mockResolvedValue({ id: "pi_old", status: "canceled" });

    const response = await pay("card");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ totalCents: 3090, cardFeeCents: 90, clientSecret: "test-secret" });
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ totalCents: 3090, stripePaymentIntentId: "pi_new" });
    expect(stripeMock.create).toHaveBeenCalledTimes(1);
  });

  it("does not replace an intent whose terminal cancellation cannot be confirmed", async () => {
    await db.doc("orders/one").update({ totalCents: 3090, cardFeeCents: 90, paymentMethod: "card", stripePaymentIntentId: "pi_old" });
    stripeMock.cancel.mockRejectedValue(new Error("Intent is processing"));
    stripeMock.retrieve.mockResolvedValue({ id: "pi_old", status: "processing" });

    expect((await pay("zelle")).status).toBe(409);
    expect(stripeMock.create).not.toHaveBeenCalled();
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ totalCents: 3090, cardFeeCents: 90, paymentMethod: "card", stripePaymentIntentId: "pi_old" });
  });
});
