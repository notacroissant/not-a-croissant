import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import type Stripe from "stripe";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "../types";

vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Emulator required");
    const app = getApps().find(a => a.name === "invoice-sync-test") ?? initializeApp({ projectId: "demo-nac-invoice-sync" }, "invoice-sync-test");
    return getFirestore(app);
  },
  adminBucket: () => ({ file: () => ({ save: async () => {} }), getFiles: async () => [[]] }),
  verifyBearer: async (auth: string) => auth === "Bearer admin" ? { uid: "admin1" } : auth === "Bearer customer" ? { uid: "customer1" } : auth === "Bearer editor" ? { uid: "editor1" } : null,
}));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "127.0.0.1", rateLimit: async () => ({ ok: true }) }));
vi.mock("@/lib/backupServer", () => ({ runBackup: async () => ({ state: "ok" }) }));
vi.mock("@/lib/notifyError", () => ({ notifyError: vi.fn() }));
const sendEmail = vi.fn(async (..._args: unknown[]) => true);
vi.mock("@/lib/email", () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a), paymentConfirmedEmail: vi.fn(() => ({ subject: "Payment confirmed", body: "Paid" })), paymentReminderEmail: vi.fn(() => ({ subject: "test", html: "test" })) }));
const invoices = new Map<string, Stripe.Invoice>();
const retrieve = vi.fn(async (id: string) => {
  const invoice = invoices.get(id);
  if (!invoice) throw new Error("Invoice not found");
  return invoice;
});
const payments = vi.fn(async (params: Record<string, unknown>) => ({ data: params.invoice ? [{ payment: { type: "payment_intent", payment_intent: "pi_invoice" }, invoice: params.invoice, status: "paid", currency: "usd", amount_paid: invoices.get(String(params.invoice))?.amount_paid ?? 3000 }] : [{ invoice: "in_paid" }], has_more: false }));
const chargedAt = 1789400000;
const charge = vi.fn(async () => ({ balance_transaction: { fee: 117 }, paid: true, status: "succeeded", created: chargedAt }));
const intent = vi.fn(async (id: string) => ({ id, status: "succeeded", currency: "usd", latest_charge: "ch_invoice", amount_received: 3000 }));
vi.mock("@/lib/stripe", () => ({ stripe: {
  invoices: { retrieve: (id: string) => retrieve(id) },
  invoicePayments: { list: (p: Record<string, unknown>) => payments(p) },
  paymentIntents: { retrieve: (id: string) => intent(id) },
  charges: { retrieve: () => charge() },
  webhooks: { constructEvent: (raw: string, sig: string) => { if (sig !== "valid") throw new Error("Invalid signature"); return JSON.parse(raw); } },
} }));

let db: FirebaseFirestore.Firestore;
let sync: typeof import("../stripeInvoiceSync").syncStripeInvoice;
let webhook: (req: Request) => Promise<Response>;
let refresh: (req: Request) => Promise<Response>;
let confirm: (req: Request) => Promise<Response>;
let cleanup: (req: Request) => Promise<Response>;
let serial = 0;
function paidInvoice(id: string, orderId: string, over: Partial<Stripe.Invoice> = {}) {
  return { id, status: "paid", currency: "usd", amount_due: 3000, amount_paid: 3000, amount_remaining: 0, hosted_invoice_url: "https://invoice.stripe.com/test", metadata: { orderId }, ...over } as Stripe.Invoice;
}
async function seed(over: Partial<Order> = {}) {
  const id = `invoiceOrder${++serial}`;
  const invoiceId = `in_test${serial}`;
  await db.doc(`orders/${id}`).set({ orderNum: `#${serial}`, userId: "customer1", customerEmail: "customer@example.com", items: [], status: 0, paymentMethod: "card", paymentStatus: "pending", totalCents: 3000, stripeInvoiceId: invoiceId, stripeInvoiceStatus: "open", createdAt: 1, ...over });
  invoices.set(invoiceId, paidInvoice(invoiceId, id));
  return { id, invoiceId };
}
const read = async (id: string) => (await db.doc(`orders/${id}`).get()).data() as Order;
const request = (who: string, body: unknown) => new Request("http://x/api/orders/sync-invoices", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${who}` }, body: JSON.stringify(body) });
const event = (type: string, object: unknown, sig = "valid") => webhook(new Request("http://x/api/stripe-webhook", { method: "POST", headers: { "stripe-signature": sig }, body: JSON.stringify({ type, data: { object } }) }));

beforeAll(async () => {
  if (!enabled) return;
  process.env.STRIPE_WEBHOOK_SECRET = "test_webhook_secret";
  db = (await import("../firebase/admin")).adminDb();
  ({ syncStripeInvoice: sync } = await import("../stripeInvoiceSync"));
  ({ POST: webhook } = await import("@/app/api/stripe-webhook/route"));
  ({ POST: refresh } = await import("@/app/api/orders/sync-invoices/route"));
  ({ POST: confirm } = await import("@/app/api/orders/confirm-payment/route"));
  ({ GET: cleanup } = await import("@/app/api/cron/cleanup-orders/route"));
  await db.doc("users/admin1").set({ role: "admin" });
  await db.doc("users/customer1").set({ role: "customer" });
  await db.doc("users/editor1").set({ role: "editor" });
});
beforeEach(() => { retrieve.mockClear(); charge.mockClear(); payments.mockClear(); sendEmail.mockClear(); intent.mockClear(); });

describe.skipIf(!enabled)("Stripe invoice recovery", () => {
  it.each(["zelle", "cash", "card", "other"] as const)("records real online settlement for an original %s invoice", async paymentMethod => {
    const { id, invoiceId } = await seed({ paymentMethod, paymentStatus: "paid" });
    await sync(invoiceId, { orderId: id });
    expect(await read(id)).toMatchObject({ paymentMethod, paymentStatus: "paid", stripeInvoicePaymentSource: "stripe", stripeInvoicePaymentIntentId: "pi_invoice", stripeFeeCents: 117, chargedCents: 3000 });
  });

  it("records a paid-out-of-band invoice as external with zero Stripe fee", async () => {
    const { id, invoiceId } = await seed({ stripeFeeCents: 117 });
    payments.mockResolvedValueOnce({ data: [], has_more: false });
    await sync(invoiceId, { orderId: id });
    expect(await read(id)).toMatchObject({ paymentStatus: "paid", stripeInvoicePaymentSource: "external", stripeInvoicePaymentIntentId: null, stripeFeeCents: 0, paidAtSource: "manual" });
    expect(charge).not.toHaveBeenCalled();
  });

  it("does not turn a payment lookup failure into an external settlement", async () => {
    const { id, invoiceId } = await seed();
    payments.mockRejectedValueOnce(new Error("test lookup unavailable"));
    await sync(invoiceId, { orderId: id });
    expect(await read(id)).toMatchObject({ paymentStatus: "paid", stripeInvoicePaymentSource: "unknown", stripeInvoicePaymentIntentId: null });
    expect((await read(id)).stripeInvoiceSyncReview).toMatch(/consultar los pagos/);
    expect(charge).not.toHaveBeenCalled();
  });

  it("recovers a closed historical invoice's source and fee without reopening the order", async () => {
    const { id, invoiceId } = await seed({ paymentStatus: "refunded", cancelledAt: 1234, stripeInvoiceStatus: "paid" });
    const response = await refresh(request("admin", { orderIds: [id] }));
    expect(response.status).toBe(200);
    expect(await read(id)).toMatchObject({ paymentStatus: "refunded", cancelledAt: 1234, stripeInvoiceId: invoiceId, stripeInvoicePaymentSource: "stripe", stripeFeeCents: 117, stripeInvoiceSyncReview: null });
  });

  it.each(["invoice.paid", "invoice.payment_succeeded", "invoice.sent", "invoice.payment_failed"])("uses current Stripe state for %s", async type => {
    const { id, invoiceId } = await seed({ balanceDueCents: 3000 });
    const res = await event(type, paidInvoice(invoiceId, id, { status: "open", amount_paid: 0 }));
    expect(res.status).toBe(200);
    expect(await read(id)).toMatchObject({ paymentStatus: "paid", stripeInvoiceStatus: "paid", stripeInvoiceId: invoiceId, balanceDueCents: 0, stripeFeeCents: 117 });
    expect(sendEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ orderId: id, dedupeKey: "order-event:payment-confirmed:v1", to: "customer@example.com" }));
  });

  it("finds the invoice for a successful PaymentIntent without order metadata", async () => {
    const { id } = await seed({ stripeInvoiceId: "in_paid" });
    invoices.set("in_paid", paidInvoice("in_paid", id));
    expect((await event("payment_intent.succeeded", { id: "pi_invoice", metadata: {} })).status).toBe(200);
    expect(payments).toHaveBeenCalledWith(expect.objectContaining({ payment: { type: "payment_intent", payment_intent: "pi_invoice" } }));
    expect((await read(id)).paymentStatus).toBe("paid");
  });

  it.each(["admin", "customer"])("recovers already-paid old invoices from the %s order list", async who => {
    const { id } = await seed();
    const response = await refresh(request(who, { orderIds: [id] }));
    expect(await response.json()).toMatchObject({ ok: true, results: [{ orderId: id, paid: true }] });
    expect((await read(id)).paymentStatus).toBe("paid");
  });

  it("confirms an invoice on the return page without a stored PaymentIntent", async () => {
    const { id } = await seed();
    expect(await (await confirm(request("customer", { orderId: id }))).json()).toMatchObject({ paid: true });
    expect((await read(id)).paymentStatus).toBe("paid");
  });

  it("records the invoice's actual payment time and preserves it on later syncs", async () => {
    const { id, invoiceId } = await seed();
    invoices.set(invoiceId, paidInvoice(invoiceId, id, { status_transitions: { paid_at: chargedAt, finalized_at: chargedAt - 86400, marked_uncollectible_at: null, voided_at: null } }));
    await sync(invoiceId);
    expect(await read(id)).toMatchObject({ paidAt: chargedAt * 1000, paidAtSource: "stripe" });
    invoices.set(invoiceId, paidInvoice(invoiceId, id, { status_transitions: { paid_at: chargedAt + 86400, finalized_at: chargedAt, marked_uncollectible_at: null, voided_at: null } }));
    await sync(invoiceId);
    expect((await read(id)).paidAt).toBe(chargedAt * 1000);
  });

  it("records the charge time, never the order creation time, on payment recovery", async () => {
    const { id } = await seed({ stripeInvoiceId: null, stripePaymentIntentId: "pi_invoice" });
    expect(await (await confirm(request("customer", { orderId: id }))).json()).toMatchObject({ paid: true });
    expect(await read(id)).toMatchObject({ paidAt: chargedAt * 1000, paidAtSource: "stripe" });
  });

  it("does not report paid when the order was cancelled during the Stripe lookup", async () => {
    const { id } = await seed({ stripeInvoiceId: null, stripePaymentIntentId: "pi_invoice" });
    intent.mockImplementationOnce(async () => {
      await db.doc(`orders/${id}`).update({ cancelledAt: Date.now() });
      return { id: "pi_invoice", status: "succeeded", currency: "usd", latest_charge: "ch_invoice", amount_received: 3000 };
    });
    expect(await (await confirm(request("customer", { orderId: id }))).json()).toMatchObject({ paid: false });
    expect((await read(id)).paymentStatus).toBe("pending");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("still recovers a direct card payment after an earlier invoice was voided", async () => {
    const { id, invoiceId } = await seed({ stripeInvoiceStatus: "void", stripePaymentIntentId: "pi_direct" });
    invoices.set(invoiceId, paidInvoice(invoiceId, id, { status: "void", amount_paid: 0, amount_remaining: 3000 }));
    expect(await (await confirm(request("customer", { orderId: id }))).json()).toMatchObject({ paid: true });
    expect(await read(id)).toMatchObject({ paymentStatus: "paid", stripeInvoiceStatus: "void" });
  });

  it("does not overwrite paid with an older open invoice snapshot", async () => {
    const { id, invoiceId } = await seed();
    await sync(invoiceId);
    invoices.set(invoiceId, paidInvoice(invoiceId, id, { status: "open", amount_paid: 0 }));
    await sync(invoiceId, { paymentFailed: true });
    expect(await read(id)).toMatchObject({ paymentStatus: "paid", stripeInvoiceStatus: "paid" });
  });

  it("duplicate and concurrent deliveries settle once and do not duplicate payment mail", async () => {
    const { id, invoiceId } = await seed();
    await Promise.all([sync(invoiceId), sync(invoiceId), sync(invoiceId)]);
    const logs = await db.collection("auditLog").where("meta.orderId", "==", id).get();
    expect(logs.size).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    await sync(invoiceId);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect((await read(id)).paymentStatus).toBe("paid");
  });

  it("retains a paid invoice as a review case if the order grew after invoicing", async () => {
    const { id, invoiceId } = await seed({ totalCents: 63000 });
    await sync(invoiceId);
    expect(await read(id)).toMatchObject({ paymentStatus: "pending", stripeInvoiceStatus: "paid", balanceDueCents: 60000 });
    expect((await read(id)).stripeInvoiceSyncReview).toBeTruthy();
  });

  it.each([{ cancelledAt: 1 }, { paymentStatus: "refunded" as const }])("does not reopen a closed order: %s", async over => {
    const { id, invoiceId } = await seed(over);
    await sync(invoiceId);
    expect(await read(id)).toMatchObject({ ...over, stripeInvoiceStatus: "paid" });
    expect((await read(id)).paymentStatus).not.toBe("paid");
  });

  it.each([{ currency: "eur" }, { amount_remaining: 500 }])("does not settle an inconsistent paid invoice: %s", async over => {
    const { id, invoiceId } = await seed();
    invoices.set(invoiceId, paidInvoice(invoiceId, id, over));
    await sync(invoiceId);
    expect((await read(id)).paymentStatus).toBe("pending");
  });

  it("records payment even when fee retrieval fails", async () => {
    const { id, invoiceId } = await seed();
    charge.mockRejectedValueOnce(new Error("Fee unavailable"));
    await sync(invoiceId);
    expect((await read(id)).paymentStatus).toBe("paid");
  });

  it("a replaced invoice cannot update the current invoice or payment", async () => {
    const { id, invoiceId } = await seed();
    await db.doc(`orders/${id}`).update({ stripeInvoiceId: "in_new" });
    expect(await sync(invoiceId)).toMatchObject({ matched: false });
    expect(await read(id)).toMatchObject({ stripeInvoiceId: "in_new", paymentStatus: "pending" });
  });

  it("links an existing order by explicit metadata, without creating phantom orders", async () => {
    const { id, invoiceId } = await seed({ stripeInvoiceId: null });
    await sync(invoiceId);
    expect(await read(id)).toMatchObject({ stripeInvoiceId: invoiceId, paymentStatus: "paid" });
    invoices.set("in_orphan", paidInvoice("in_orphan", "missing"));
    expect(await sync("in_orphan")).toMatchObject({ matched: false });
    expect((await db.doc("orders/missing").get()).exists).toBe(false);
  });

  it("does not apply a read after the invoice link changes in flight", async () => {
    const { id, invoiceId } = await seed();
    retrieve.mockImplementationOnce(async () => {
      await db.doc(`orders/${id}`).update({ stripeInvoiceId: "in_replaced" });
      return invoices.get(invoiceId)!;
    });
    await sync(invoiceId, { orderId: id });
    expect((await read(id)).paymentStatus).toBe("pending");
  });

  it("does not settle duplicate or conflicting invoice links", async () => {
    const first = await seed();
    const second = await seed({ stripeInvoiceId: first.invoiceId });
    await expect(sync(first.invoiceId, { orderId: first.id })).rejects.toThrow(/más de un pedido/);
    expect((await read(first.id)).paymentStatus).toBe("pending");
    expect((await read(second.id)).paymentStatus).toBe("pending");
    const third = await seed();
    invoices.set(third.invoiceId, paidInvoice(third.invoiceId, "differentOrder"));
    await expect(sync(third.invoiceId, { orderId: third.id })).rejects.toThrow(/vínculos distintos/);
    expect((await read(third.id)).paymentStatus).toBe("pending");
  });

  it("leaves failures visible and does not invent a paid state when Stripe is down", async () => {
    const { id, invoiceId } = await seed();
    retrieve.mockRejectedValueOnce(new Error("Stripe unavailable"));
    expect(await (await refresh(request("admin", { orderIds: [id] }))).json()).toMatchObject({ ok: false, results: [{ orderId: id, error: true }] });
    expect((await read(id)).paymentStatus).toBe("pending");
    retrieve.mockRejectedValueOnce(new Error("Stripe unavailable"));
    expect((await event("invoice.paid", { id: invoiceId })).status).toBe(500);
  });

  it("respects invoice terms instead of reminding or cancelling them after 48 hours", async () => {
    const older = await seed({ fulfillment: "pickup", createdAt: Date.now() - 72 * 60 * 60_000 });
    const recent = await seed({ fulfillment: "pickup", createdAt: Date.now() - 36 * 60 * 60_000 });
    const abandoned = await seed({ fulfillment: "pickup", stripeInvoiceId: null, createdAt: Date.now() - 72 * 60 * 60_000 });
    process.env.CRON_SECRET = "test_cron_secret";
    const response = await cleanup(new Request("http://x/api/cron/cleanup-orders", { headers: { Authorization: "Bearer test_cron_secret" } }));
    expect(response.status).toBe(200);
    expect((await read(older.id)).cancelledAt).toBeFalsy();
    expect((await read(recent.id)).paymentReminderAt).toBeFalsy();
    expect((await read(abandoned.id)).cancelledAt).toBeTruthy();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("rejects unsigned events, anonymous requests, foreign orders and invalid batches", async () => {
    const { id, invoiceId } = await seed({ userId: "other" });
    expect((await event("invoice.paid", { id: invoiceId }, "bad")).status).toBe(400);
    expect((await refresh(request("none", { orderIds: [id] }))).status).toBe(401);
    expect((await refresh(request("customer", { orderIds: [id] }))).status).toBe(403);
    expect((await refresh(request("editor", { orderIds: [id] }))).status).toBe(403);
    expect((await refresh(request("admin", { orderIds: ["../bad"] }))).status).toBe(400);
    expect((await refresh(request("admin", { orderIds: Array(11).fill(id) }))).status).toBe(400);
    expect(retrieve).not.toHaveBeenCalled();
  });
});

