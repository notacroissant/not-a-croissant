import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(), tail: Promise.resolve(), failFinalization: false,
  refund: vi.fn(), retrieveRefund: vi.fn(), intent: vi.fn(), invoice: vi.fn(), invoicePayments: vi.fn(), email: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => db, verifyAdmin: async () => ({ uid: "test-admin" }) }));
vi.mock("@/lib/stripe", () => ({ stripe: {
  refunds: { create: state.refund, retrieve: state.retrieveRefund },
  paymentIntents: { retrieve: state.intent },
  invoices: { retrieve: state.invoice }, invoicePayments: { list: state.invoicePayments },
} }));
vi.mock("@/lib/email", () => ({ sendEmail: state.email, refundEmail: () => ({}), orderCancelledEmail: (...args: unknown[]) => ({ body: String(args[4]) }) }));
vi.mock("@/lib/audit", () => ({ auditLog: async () => {}, actorFrom: (actor: unknown) => actor }));
vi.mock("@/lib/gcal", () => ({ sincronizarEntregaEnSegundoPlano: () => {} }));

import { POST as refundRoute } from "@/app/api/orders/refund/route";
import { POST as cancelRoute } from "@/app/api/orders/cancel/route";
import { REFUND_RETRY_WINDOW_MS } from "../orderRefundOperation";
import type { OrderRefundOperation } from "../types";

function reference(path: string) { return { path, id: path.split("/").at(-1)!, get: async () => snapshot(path) }; }
function snapshot(path: string) {
  const data = structuredClone(state.docs.get(path));
  return { id: path.split("/").at(-1)!, ref: reference(path), exists: !!data, data: () => data };
}
type Reference = ReturnType<typeof reference>;
type Transaction = { get: (ref: Reference) => Promise<ReturnType<typeof snapshot>>; update: (ref: Reference, patch: Record<string, unknown>) => void };
// Transactions are serialized and commit all writes together. Real routes and
// helpers run unchanged; only the database and external service boundaries fake.
const db = {
  doc: reference,
  runTransaction<T>(work: (transaction: Transaction) => Promise<T>): Promise<T> {
    const result = state.tail.then(async () => {
      const writes: { ref: Reference; patch: Record<string, unknown> }[] = [];
      const value = await work({ get: async ref => snapshot(ref.path), update: (ref, patch) => { writes.push({ ref, patch }); } });
      if (state.failFinalization && writes.some(w => (w.patch.refundOperation as OrderRefundOperation | undefined)?.status === "completed")) {
        state.failFinalization = false;
        throw new Error("Test: database commit interrupted");
      }
      for (const { ref, patch } of writes) state.docs.set(ref.path, { ...state.docs.get(ref.path), ...patch });
      return value;
    });
    state.tail = result.then(() => undefined, () => undefined);
    return result;
  },
};
const order = () => state.docs.get("orders/test-order")!;
const operation = () => order().refundOperation as OrderRefundOperation;
const inventory = () => state.docs.get("products/cf")!.stock;
const request = (body: Record<string, unknown>) => new Request("https://example.test/api/orders/refund", {
  method: "POST", body: JSON.stringify({ orderId: "test-order", ...body }),
});
const refund = (amountCents = 1000, expectedRefundedCents = Number(order().refundedCents ?? 0)) => refundRoute(request({ amountCents, expectedRefundedCents }));
const cancel = (expectedRefundedCents = Number(order().refundedCents ?? 0), cancellationReason: unknown = "We need 24 hours to prepare your order.") => cancelRoute(request({ expectedRefundedCents, cancellationReason }));
const refundedObject = (args: { amount: number; payment_intent: string }, id = "re_test") => ({
  id, amount: args.amount, currency: "usd", payment_intent: args.payment_intent, status: "succeeded",
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function sharedInvoice() {
  Object.assign(order(), { stripePaymentIntentId: null, stripeInvoiceId: "in_test", stripeInvoiceStatus: "paid", stripeInvoicePaymentSource: "stripe" });
  state.intent.mockResolvedValue({ id: "pi_test", status: "succeeded", currency: "usd", amount_received: 6000 });
  state.invoice.mockResolvedValue({ id: "in_test", status: "paid", currency: "usd", amount_due: 3000, amount_paid: 3000, amount_remaining: 0, metadata: { orderId: "test-order" } });
  state.invoicePayments.mockResolvedValue({ data: [{ invoice: "in_test", status: "paid", currency: "usd", amount_paid: 3000, payment: { type: "payment_intent", payment_intent: "pi_test" } }], has_more: false });
}

beforeEach(() => {
  vi.resetAllMocks(); state.docs.clear(); state.tail = Promise.resolve(); state.failFinalization = false;
  state.docs.set("orders/test-order", {
    orderNum: "TEST-REVIEW", userId: "test", customerEmail: "customer@example.test", items: [{ productId: "cf", qty: 1 }],
    paymentStatus: "paid", paymentMethod: "card", totalCents: 3000, chargedCents: 3000, refundedCents: 0,
    stripePaymentIntentId: "pi_test", stripeInvoiceId: null, cancelledAt: null,
  });
  state.docs.set("products/cf", { stock: 9 });
  state.intent.mockResolvedValue({ id: "pi_test", status: "succeeded", currency: "usd", amount_received: 3000 });
  state.refund.mockImplementation(async args => refundedObject(args));
  state.retrieveRefund.mockImplementation(async id => refundedObject({ amount: operation().amountCents, payment_intent: operation().paymentIntentId! }, id));
  state.email.mockResolvedValue(true);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe("durable refund/cancellation operations", () => {
  it("keeps money and ledger equal in the audited A/B/C failure ordering", async () => {
    const firstStarted = deferred<void>(), firstResult = deferred<ReturnType<typeof refundedObject>>();
    const attempts: string[] = [], money = new Map<string, ReturnType<typeof refundedObject>>();
    state.refund.mockImplementation(async (args, options) => {
      const key = options.idempotencyKey; attempts.push(key);
      if (attempts.length === 1) { firstStarted.resolve(); return firstResult.promise; }
      if (!money.has(key)) money.set(key, refundedObject(args, `re_${money.size + 1}`));
      return money.get(key);
    });
    const first = refund(1000, 0); await firstStarted.promise;
    const second = await refund(1000, 0);
    firstResult.reject(new Error("Test: first request fails after overlapping request completed"));
    const failed = await first;
    const third = await refund(1000, 1000);
    expect([failed.status, second.status, third.status]).toEqual([502, 200, 200]);
    expect(attempts).toHaveLength(3);
    expect(attempts[0]).toBe(attempts[1]);
    expect(attempts[2]).not.toBe(attempts[1]);
    expect([...money.values()].reduce((total, row) => total + row.amount, 0)).toBe(2000);
    expect(order().refundedCents).toBe(2000);
    expect(order().paymentStatus).toBe("paid");
    expect(state.email).toHaveBeenCalledTimes(2);
  });

  it.each(["direct", "shared invoice"])("reserves cancellation before Stripe and blocks a partial refund (%s)", async kind => {
    if (kind === "shared invoice") sharedInvoice();
    const started = deferred<void>(), result = deferred<ReturnType<typeof refundedObject>>();
    state.refund.mockImplementationOnce(async () => { started.resolve(); return result.promise; });
    const pending = cancel(0); await started.promise;
    expect((await refund(1000, 0)).status).toBe(409);
    expect(order().refundedCents).toBe(0); expect(order().cancelledAt).toBeNull(); expect(inventory()).toBe(9);
    result.resolve(refundedObject({ amount: 3000, payment_intent: "pi_test" }));
    expect((await pending).status).toBe(200);
    expect(order()).toMatchObject({ refundedCents: 3000, paymentStatus: "refunded" });
    expect(order().cancelledAt).toBeTypeOf("number"); expect(inventory()).toBe(10);
    expect(state.refund).toHaveBeenCalledTimes(1); expect(state.email).toHaveBeenCalledTimes(1);
  });

  it.each(["direct", "shared invoice"])("blocks cancellation during a partial, then refunds only the remaining balance (%s)", async kind => {
    if (kind === "shared invoice") sharedInvoice();
    const started = deferred<void>(), result = deferred<ReturnType<typeof refundedObject>>();
    state.refund.mockImplementationOnce(async () => { started.resolve(); return result.promise; });
    const pending = refund(1000, 0); await started.promise;
    expect((await cancel(0)).status).toBe(409);
    result.resolve(refundedObject({ amount: 1000, payment_intent: "pi_test" }));
    expect((await pending).status).toBe(200);
    expect(inventory()).toBe(9);
    expect((await cancel(1000)).status).toBe(200);
    expect(state.refund.mock.calls.map(call => call[0].amount)).toEqual([1000, 2000]);
    expect(order()).toMatchObject({ refundedCents: 3000, paymentStatus: "refunded" });
    expect(inventory()).toBe(10);
  });

  it("retries a response lost after Stripe moved money with the same key, then treats a stale replay as completed", async () => {
    let actualRefunded = 0;
    const cache = new Map<string, ReturnType<typeof refundedObject>>();
    state.refund.mockImplementation(async (args, options) => {
      const key = options.idempotencyKey;
      if (cache.has(key)) return cache.get(key);
      actualRefunded += args.amount; cache.set(key, refundedObject(args));
      throw new Error("Test: refund succeeded but response was lost");
    });
    expect((await refund(1000, 0)).status).toBe(502);
    expect(order()).toMatchObject({ refundedCents: 0, paymentStatus: "paid" });
    expect(operation().status).toBe("pending"); expect(state.email).not.toHaveBeenCalled();
    expect((await refund(1000, 0)).status).toBe(200);
    expect((await refund(1000, 0)).status).toBe(200);
    expect(state.refund).toHaveBeenCalledTimes(2);
    expect(actualRefunded).toBe(1000); expect(order().refundedCents).toBe(1000);
    expect(state.email).toHaveBeenCalledTimes(1);
  });

  it("does not reissue an unresolved operation after Stripe's key-retention window", async () => {
    state.refund.mockRejectedValueOnce(new Error("Test: response unknown"));
    expect((await refund(1000, 0)).status).toBe(502);
    operation().createdAt = Date.now() - REFUND_RETRY_WINDOW_MS - 1;
    expect((await refund(1000, 0)).status).toBe(409);
    expect(state.refund).toHaveBeenCalledTimes(1); expect(order().refundedCents).toBe(0);
    expect(operation().status).toBe("review");
  });

  it("recovers a known pending refund by ID, including beyond the key-retention window", async () => {
    state.refund.mockImplementationOnce(async args => ({ ...refundedObject(args), status: "pending" }));
    expect((await cancel(0)).status).toBe(409);
    expect(order().refundedCents).toBe(0); expect(inventory()).toBe(9);
    operation().createdAt = Date.now() - REFUND_RETRY_WINDOW_MS - 1;
    expect((await cancel(0)).status).toBe(200);
    expect(state.refund).toHaveBeenCalledTimes(1); expect(state.retrieveRefund).toHaveBeenCalledTimes(1);
    expect(order().refundedCents).toBe(3000); expect(inventory()).toBe(10);
  });

  it("keeps a failed Stripe refund pending review without closing the order or making another refund", async () => {
    state.refund.mockImplementationOnce(async args => ({ ...refundedObject(args), status: "failed" }));
    state.retrieveRefund.mockResolvedValue({ ...refundedObject({ amount: 3000, payment_intent: "pi_test" }), status: "failed" });
    expect((await cancel(0)).status).toBe(409); expect((await cancel(0)).status).toBe(409);
    expect(order().cancelledAt).toBeNull(); expect(order().refundedCents).toBe(0); expect(inventory()).toBe(9);
    expect(state.refund).toHaveBeenCalledTimes(1); expect(state.email).not.toHaveBeenCalled();
  });

  it("retries an interrupted final commit without a second refund or a double inventory return", async () => {
    state.failFinalization = true;
    expect((await cancel(0)).status).toBe(502);
    expect(operation().stripeRefundId).toBe("re_test"); expect(operation().status).toBe("pending");
    expect(order().refundedCents).toBe(0); expect(order().cancelledAt).toBeNull(); expect(inventory()).toBe(9);
    expect((await cancel(0)).status).toBe(200); expect((await cancel(0)).status).toBe(200);
    expect(state.refund).toHaveBeenCalledTimes(1); expect(state.retrieveRefund).toHaveBeenCalledTimes(1);
    expect(order().refundedCents).toBe(3000); expect(inventory()).toBe(10); expect(state.email).toHaveBeenCalledTimes(1);
  });

  it("finalizes simultaneous identical cancellations only once", async () => {
    expect((await Promise.all([cancel(0), cancel(0)])).map(r => r.status)).toEqual([200, 200]);
    expect(new Set(state.refund.mock.calls.map(call => call[1].idempotencyKey)).size).toBe(1);
    expect(order().refundedCents).toBe(3000); expect(inventory()).toBe(10); expect(state.email).toHaveBeenCalledTimes(1);
  });

  it("requires the displayed balance and rejects a stale different action before touching Stripe", async () => {
    expect((await refundRoute(request({ amountCents: 1000 }))).status).toBe(400);
    expect((await cancelRoute(request({}))).status).toBe(400);
    Object.assign(order(), { refundedCents: 500 });
    expect((await refund(1000, 0)).status).toBe(409);
    expect(state.refund).not.toHaveBeenCalled(); expect(state.intent).not.toHaveBeenCalled();
  });

  it("uses the same balance guard for manual refunds while keeping them outside Stripe", async () => {
    Object.assign(order(), { stripePaymentIntentId: null, paymentMethod: "zelle" });
    expect((await refund(1000, 0)).status).toBe(200); expect((await refund(1000, 0)).status).toBe(200);
    expect(order().refundedCents).toBe(1000);
    expect((await refund(1000, 1000)).status).toBe(200); expect(order().refundedCents).toBe(2000);
    expect(state.refund).not.toHaveBeenCalled(); expect(state.email).toHaveBeenCalledTimes(2);
  });
});



describe("cancellation reason ownership", () => {
  it.each([undefined, null, {}, "", "  ", "x".repeat(501)])("rejects invalid reasons before refunding: %j", async cancellationReason => {
    expect((await cancelRoute(request({ expectedRefundedCents: 0, cancellationReason }))).status).toBe(400);
    expect(state.refund).not.toHaveBeenCalled();
    expect(order().refundOperation).toBeUndefined();
    expect(order().cancelledAt).toBeNull();
    expect(inventory()).toBe(9);
    expect(state.email).not.toHaveBeenCalled();
  });

  it("preserves the first explanation across an interrupted commit and a changed retry", async () => {
    state.failFinalization = true;
    expect((await cancel(0, "  Original reason  ")).status).toBe(502);
    expect(operation().cancellationReason).toBe("Original reason");
    expect(order().cancellationReason).toBeUndefined();
    expect(state.email).not.toHaveBeenCalled();
    expect((await cancel(0, "Different retry reason")).status).toBe(200);
    expect(order().cancellationReason).toBe("Original reason");
    expect(state.email).toHaveBeenCalledWith(expect.objectContaining({ body: "Original reason" }));
    expect(state.refund).toHaveBeenCalledTimes(1);
    expect(inventory()).toBe(10);
    expect((await cancel(0, "Another retry")).status).toBe(200);
    expect(order().cancellationReason).toBe("Original reason");
    expect(state.email).toHaveBeenCalledTimes(1);
  });

  it("adds a reason when resuming a pending cancellation created before reasons existed", async () => {
    state.failFinalization = true;
    expect((await cancel(0)).status).toBe(502);
    delete operation().cancellationReason;
    expect((await cancel(0, "Customer requested cancellation")).status).toBe(200);
    expect(order().cancellationReason).toBe("Customer requested cancellation");
    expect(state.refund).toHaveBeenCalledTimes(1);
  });
});
