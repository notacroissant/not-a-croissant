import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "../types";

vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Emulator required");
    return getFirestore(getApps().find(a => a.name === "cancellation-test") ?? initializeApp({ projectId: "demo-nac-cancellation" }, "cancellation-test"));
  },
  verifyAdmin: async (header: string) => header === "Bearer admin" ? { uid: "admin" } : null,
  verifyBearer: async () => ({ uid: "customer" }),
}));
const external = vi.hoisted(() => ({ refund: vi.fn(async (a: { amount: number; payment_intent: string }, _options: unknown) => ({ id: "re_test", amount: a.amount, currency: "usd", payment_intent: a.payment_intent, status: "succeeded" })), retrieveRefund: vi.fn(async (id: string) => ({ id, amount: 1500, currency: "usd", payment_intent: "pi_paid", status: "succeeded" })), cancelIntent: vi.fn(async (id: string) => ({ id, status: "canceled" })), createIntent: vi.fn(async () => ({ id: "pi_new", client_secret: "secret_new" })), mail: vi.fn(async () => true) }));
const invoicePayments = vi.hoisted(() => vi.fn(async () => ({ data: [] as unknown[], has_more: false })));
vi.mock("@/lib/stripe", () => ({ stripe: {
  refunds: { create: external.refund, retrieve: external.retrieveRefund },
  paymentIntents: { cancel: external.cancelIntent, create: external.createIntent, retrieve: async (id: string) => ({ id, status: "succeeded", currency: "usd", amount_received: 3000 }) },
  invoices: { retrieve: async (id: string) => ({ id, status: "paid", currency: "usd", amount_due: 1500, amount_paid: 1500, amount_remaining: 0, metadata: { orderId: "one" } }) },
  invoicePayments: { list: invoicePayments },
} }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "local", rateLimit: async () => ({ ok: true }), tooManyRequests: () => new Response("Limited", { status: 429 }) }));
vi.mock("@/lib/email", () => ({ sendEmail: external.mail, orderCancelledEmail: vi.fn((..._args: unknown[]) => ({ subject: "Cancelled", html: "" })), paymentReminderEmail: () => ({ subject: "Reminder", html: "" }) }));
vi.mock("@/lib/backupServer", () => ({ runBackup: async () => ({ state: "ok" }) }));
vi.mock("@/lib/audit", () => ({ auditLog: async () => {}, actorFrom: () => ({ uid: "admin" }) }));
vi.mock("@/lib/gcal", () => ({ reconciliarEntregasDesde: vi.fn(), sincronizarEntregaEnSegundoPlano: vi.fn() }));
let db: FirebaseFirestore.Firestore;
let stock: typeof import("../stock");
let post: typeof import("@/app/api/orders/cancel/route").POST;
const request = async (expectedRefundedCents?: number, cancellationReason: unknown = "Necesitamos 24 horas de anticipación.") => post(new Request("http://test/api/orders/cancel", { method: "POST", headers: { Authorization: "Bearer admin" }, body: JSON.stringify({ orderId: "one", cancellationReason, expectedRefundedCents: expectedRefundedCents ?? (await read()).refundedCents ?? 0 }) }));
const read = async () => (await db.doc("orders/one").get()).data()!;
const inventory = async () => (await db.doc("products/cf").get()).data()?.stock;
const expire = () => stock.cancelOrderAndRestoreStock("one", { canCancel: order => stock.canExpireUnpaidOrder(order, 100), now: 1000 });

beforeAll(async () => {
  if (!enabled) return;
  db = (await import("../firebase/admin")).adminDb();
  stock = await import("../stock");
  ({ POST: post } = await import("@/app/api/orders/cancel/route"));
});
beforeEach(async () => {
  if (!enabled) return;
  vi.clearAllMocks(); external.refund.mockImplementation(async a => ({ id: "re_test", amount: a.amount, currency: "usd", payment_intent: a.payment_intent, status: "succeeded" })); external.cancelIntent.mockImplementation(async id => ({ id, status: "canceled" })); invoicePayments.mockResolvedValue({ data: [], has_more: false });
  await db.doc("products/cf").set({ stock: 9.5 });
  await db.doc("products/unlimited").set({ name: "Unlimited" });
  await db.doc("orders/one").set({ userId: "customer", orderNum: "TEST-1", customerEmail: "test@example.com", status: 0, paymentStatus: "pending", paymentMethod: "zelle", fulfillment: "pickup", createdAt: 1, totalCents: 1500, items: [{ productId: "cf", qty: 0.5 }, { productId: "unlimited", qty: 1 }, { productId: "deleted", qty: 1 }] });
});

describe.skipIf(!enabled)("atomic cancellation and inventory release", () => {
  it("returns a half-dozen exactly once across concurrent cron/admin attempts", async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => expire()));
    expect(results.filter(r => r.state === "cancelled")).toHaveLength(1);
    expect(await inventory()).toBe(10);
    expect(await read()).toMatchObject({ cancelledAt: 1000, stockReturnedAt: 1000 });
    expect((await db.doc("products/unlimited").get()).data()).not.toHaveProperty("stock");
    expect((await db.doc("products/deleted").get()).exists).toBe(false);
    expect((await request()).status).toBe(200);
    expect(await inventory()).toBe(10);
    expect(external.mail).not.toHaveBeenCalled();
  }, 60000);

  it.each([
    { paymentStatus: "paid" }, { paymentStatus: "refunded" }, { status: 1 },
    { zelleProofUrl: "receipt" }, { zelleMarkedSentAt: 10 },
    { stripePaymentIntentId: "pi_active" }, { stripeInvoiceId: "in_active" },
  ])("rechecks current state before expiring a stale candidate: %j", async patch => {
    expect(stock.canExpireUnpaidOrder(await read() as Partial<Order>, 100)).toBe(true);
    await db.doc("orders/one").update(patch);
    expect((await expire()).state).toBe("changed");
    expect(await inventory()).toBe(9.5);
    expect((await read()).cancelledAt).toBeUndefined();
  });

  it("rolls back both stock and cancellation on an interrupted transaction", async () => {
    const original = db.runTransaction.bind(db);
    const spy = vi.spyOn(db, "runTransaction").mockImplementationOnce(async callback => original(async tx => {
      await callback(tx);
      throw new Error("Simulated failure before commit");
    }));
    await expect(expire()).rejects.toThrow("Simulated failure");
    spy.mockRestore();
    expect(await inventory()).toBe(9.5);
    expect((await read()).cancelledAt).toBeUndefined();
    expect((await expire()).state).toBe("cancelled");
    expect(await inventory()).toBe(10);
  });

  it("does not return stock again for a historical cancellation", async () => {
    await db.doc("orders/one").update({ cancelledAt: 1 });
    expect((await request()).status).toBe(200);
    expect(await inventory()).toBe(9.5);
    expect(external.refund).not.toHaveBeenCalled();
  });

  it("uses one stable Stripe refund key and sends cancellation email once", async () => {
    await db.doc("orders/one").update({ paymentStatus: "paid", paymentMethod: "card", stripePaymentIntentId: "pi_paid" });
    const results = await Promise.all([request(), request()]);
    expect(results.map(r => r.status)).toEqual([200, 200]);
    for (const args of external.refund.mock.calls) expect(args).toEqual([{ payment_intent: "pi_paid", amount: 1500 }, expect.objectContaining({ idempotencyKey: "order-resolution-one-1" })]);
    expect(await inventory()).toBe(10);
    expect(external.mail).toHaveBeenCalledTimes(1);
  }, 60000);

  it.each(["card", "zelle", "cash", "other"] as const)("cancels a paid invoice through Stripe regardless of its original %s label", async paymentMethod => {
    await db.doc("orders/one").update({ paymentStatus: "paid", paymentMethod, stripeInvoiceId: "in_one", stripeInvoiceStatus: "paid", refundedCents: 500 });
    invoicePayments.mockResolvedValueOnce({ data: [{ invoice: "in_one", status: "paid", currency: "usd", amount_paid: 1500, payment: { type: "payment_intent", payment_intent: "pi_invoice" } }], has_more: false });
    expect((await request()).status).toBe(200);
    // The 3000-cent intent can cover other invoices; this order only owns 1500,
    // of which 500 was already refunded. Never refund the entire intent.
    expect(external.refund).toHaveBeenCalledWith({ payment_intent: "pi_invoice", amount: 1000 }, expect.objectContaining({ idempotencyKey: expect.any(String) }));
    expect((await read()).paymentStatus).toBe("refunded");
    expect(await inventory()).toBe(10);
  });

  it("keeps invoice payments made out of band manual", async () => {
    await db.doc("orders/one").update({ paymentStatus: "paid", paymentMethod: "card", stripeInvoiceId: "in_one", stripeInvoiceStatus: "paid" });
    expect((await request()).status).toBe(200);
    expect(external.refund).not.toHaveBeenCalled();
    expect((await read()).paymentStatus).toBe("refunded");
  });

  it("does not cancel, restore stock or notify when the invoice source cannot be checked", async () => {
    await db.doc("orders/one").update({ paymentStatus: "paid", stripeInvoiceId: "in_one", stripeInvoiceStatus: "paid" });
    invoicePayments.mockRejectedValueOnce(new Error("Test: invoice payments unavailable"));
    expect((await request()).status).toBe(409);
    expect((await read()).cancelledAt).toBeUndefined();
    expect(await inventory()).toBe(9.5);
    expect(external.refund).not.toHaveBeenCalled();
    expect(external.mail).not.toHaveBeenCalled();
  });

  it("keeps inventory and order unchanged when refund fails", async () => {
    await db.doc("orders/one").update({ paymentStatus: "paid", paymentMethod: "card", stripePaymentIntentId: "pi_paid" });
    external.refund.mockRejectedValueOnce(new Error("Stripe unavailable"));
    expect((await request()).status).toBe(502);
    expect(await inventory()).toBe(9.5);
    expect((await read()).cancelledAt).toBeUndefined();
  });

  it("rolls back cancellation, refunded balance and stock together if finalizing a paid refund is interrupted", async () => {
    await db.doc("orders/one").update({ paymentStatus: "paid", paymentMethod: "card", stripePaymentIntentId: "pi_paid", refundedCents: 0 });
    const original = db.runTransaction.bind(db);
    let interrupted = false;
    const spy = vi.spyOn(db, "runTransaction").mockImplementation(async callback => original(async tx => {
      const result = await callback(tx);
      if (!interrupted && (result as { applied?: boolean })?.applied) {
        interrupted = true;
        throw new Error("Test: interrupted final refund commit");
      }
      return result;
    }));
    try {
      expect((await request(0)).status).toBe(502);
      expect((await read()).cancelledAt).toBeUndefined(); expect((await read()).refundedCents).toBe(0);
      expect(await inventory()).toBe(9.5);
      expect((await read()).refundOperation).toMatchObject({ status: "pending", stripeRefundId: "re_test" });
      expect((await request(0)).status).toBe(200);
      expect((await read()).refundedCents).toBe(1500); expect(await inventory()).toBe(10);
      expect(external.refund).toHaveBeenCalledTimes(1); expect(external.retrieveRefund).toHaveBeenCalledTimes(1);
      expect(external.mail).toHaveBeenCalledTimes(1);
    } finally { spy.mockRestore(); }
  });

  it("does not cancel an unpaid card order when Stripe may have settled it", async () => {
    await db.doc("orders/one").update({ paymentMethod: "card", stripePaymentIntentId: "pi_pending" });
    external.cancelIntent.mockRejectedValueOnce(new Error("Already succeeded"));
    expect((await request()).status).toBe(409);
    expect(await inventory()).toBe(9.5);
    expect((await read()).cancelledAt).toBeUndefined();
  });

  it("rechecks a payment arriving while the cancellation is prepared", async () => {
    await db.doc("orders/one").update({ paymentMethod: "card", stripePaymentIntentId: "pi_pending" });
    external.cancelIntent.mockImplementationOnce(async () => { await db.doc("orders/one").update({ paymentStatus: "paid" }); return { id: "pi_pending", status: "canceled" }; });
    expect((await request()).status).toBe(409);
    expect(await inventory()).toBe(9.5);
    expect((await read()).cancelledAt).toBeUndefined();
  });

  it("blocks cancellation while an open invoice can still be paid", async () => {
    await db.doc("orders/one").update({ stripeInvoiceId: "in_open", stripeInvoiceStatus: "open" });
    expect((await request()).status).toBe(409);
    expect(await inventory()).toBe(9.5);
  });

  it("keeps a failed reminder retryable and records only successful sends", async () => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    try {
      const { GET } = await import("@/app/api/cron/cleanup-orders/route");
      await db.doc("orders/one").update({ createdAt: Date.now() - 25 * 3600000 });
      const run = () => GET(new Request("http://test/api/cron/cleanup-orders", { headers: { Authorization: "Bearer test-secret" } }));
      external.mail.mockResolvedValueOnce(false);
      expect(await (await run()).json()).toMatchObject({ reminded: 0 });
      expect((await read()).paymentReminderAt).toBeUndefined();
      expect(await (await run()).json()).toMatchObject({ reminded: 1 });
      expect((await read()).paymentReminderAt).toBeGreaterThan(0);
    } finally { vi.unstubAllEnvs(); }
  });

  it("discards the new intent when cancellation wins while Stripe prepares payment", async () => {
    const { POST: pay } = await import("@/app/api/orders/pay/route");
    external.createIntent.mockImplementationOnce(async () => {
      await expire();
      return { id: "pi_new", client_secret: "secret_new" };
    });
    const response = await pay(new Request("http://test/api/orders/pay", { method: "POST", body: JSON.stringify({ orderId: "one", method: "card" }) }));
    expect(response.status).toBe(409);
    expect(await response.json()).not.toHaveProperty("clientSecret");
    expect(external.cancelIntent).toHaveBeenCalledWith("pi_new");
    expect((await read()).stripePaymentIntentId).toBeUndefined();
    expect(await inventory()).toBe(10);
  });

  it("does not replace an intent that may already be processing or paid", async () => {
    const { POST: pay } = await import("@/app/api/orders/pay/route");
    await db.doc("orders/one").update({ stripePaymentIntentId: "pi_processing" });
    external.cancelIntent.mockRejectedValueOnce(new Error("Cannot cancel"));
    const response = await pay(new Request("http://test/api/orders/pay", { method: "POST", body: JSON.stringify({ orderId: "one", method: "card" }) }));
    expect(response.status).toBe(409);
    expect(external.createIntent).not.toHaveBeenCalled();
  });

  it("exposes only the winning intent under simultaneous payment requests", async () => {
    const { POST: pay } = await import("@/app/api/orders/pay/route");
    let created = 0;
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    external.createIntent.mockImplementation(async () => {
      const id = `pi_concurrent_${++created}`;
      if (created === 2) release();
      await barrier;
      return { id, client_secret: `${id}_secret` };
    });
    try {
      const payRequest = () => pay(new Request("http://test/api/orders/pay", { method: "POST", body: JSON.stringify({ orderId: "one", method: "card" }) }));
      const responses = await Promise.all([payRequest(), payRequest()]);
      expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
      const payload = await responses.find(r => r.status === 200)!.json();
      const order = await read();
      expect(payload.clientSecret).toBe(`${order.stripePaymentIntentId}_secret`);
      expect(external.cancelIntent).toHaveBeenCalledTimes(1);
      expect(external.cancelIntent.mock.calls[0]).not.toContain(order.stripePaymentIntentId);
    } finally {
      external.createIntent.mockImplementation(async () => ({ id: "pi_new", client_secret: "secret_new" }));
    }
  }, 60000);
});



describe.skipIf(!enabled)("customer-facing cancellation reasons", () => {
  it.each(["pending", "paid"])("stores and emails the same reason for a %s order", async paymentStatus => {
    await db.doc("orders/one").update({ paymentStatus, adminNote: "Private production note", locale: "en" });
    const reason = "We need 24 hours to prepare your order.";
    expect((await request(0, `  ${reason}  `)).status).toBe(200);
    expect((await read()).cancellationReason).toBe(reason);
    const { orderCancelledEmail } = await import("../email");
    expect(orderCancelledEmail).toHaveBeenCalledWith("TEST-1", paymentStatus === "paid" ? 1500 : null, false, "en", reason);
    expect(external.mail).toHaveBeenCalledTimes(1);
    expect((await request(0, "A different reason")).status).toBe(200);
    expect((await read()).cancellationReason).toBe(reason);
    expect(external.mail).toHaveBeenCalledTimes(1);
  });

  it.each([null, {}, "", "   ", "x".repeat(501)])("rejects an invalid reason before changing an order: %j", async reason => {
    expect((await request(0, reason)).status).toBe(400);
    expect((await read()).cancelledAt).toBeUndefined();
    expect(await inventory()).toBe(9.5);
    expect(external.mail).not.toHaveBeenCalled();
    expect(external.refund).not.toHaveBeenCalled();
  });
});
