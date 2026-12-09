import { createHash } from "node:crypto";
import type Stripe from "stripe";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
import type { Order } from "../types";

vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const external = vi.hoisted(() => ({
  intent: vi.fn(), invoice: vi.fn(), invoicePayments: vi.fn(), cancelIntent: vi.fn(),
  charge: vi.fn(), mail: vi.fn(), audit: vi.fn(), ocr: vi.fn(),
}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => emulatorDb("welcome-payments"),
  verifyBearer: async (token: string) => token === "Bearer admin"
    ? { uid: "admin", email: "admin@example.com" }
    : token === "Bearer customer" ? { uid: "customer", email: "customer@example.com" } : null,
  verifyAdmin: async (token: string) => token === "Bearer admin" ? { uid: "admin", email: "admin@example.com" } : null,
}));
vi.mock("@/lib/stripe", () => ({ stripe: {
  paymentIntents: { retrieve: external.intent, cancel: external.cancelIntent },
  invoices: { retrieve: external.invoice }, invoicePayments: { list: external.invoicePayments },
  charges: { retrieve: external.charge },
  webhooks: { constructEvent: (raw: string, signature: string) => {
    if (signature !== "valid") throw new Error("Invalid test signature");
    return JSON.parse(raw);
  } },
} }));
vi.mock("@/lib/email", () => ({
  sendEmail: external.mail,
  paymentConfirmedEmail: () => ({ subject: "Payment confirmed", body: "test" }),
  orderCancelledEmail: () => ({ subject: "Order cancelled", body: "test" }),
  paymentReminderEmail: () => ({ subject: "Payment reminder", body: "test" }),
  zelleOrderConfirmedEmail: () => ({ subject: "Order confirmed", body: "test" }),
  zelleProofReceivedEmail: () => ({ subject: "Proof received", body: "test" }),
}));
vi.mock("@/lib/audit", () => ({ auditLog: external.audit, actorFrom: (actor: unknown) => actor }));
vi.mock("@/lib/notifyError", () => ({ notifyError: vi.fn() }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "test", rateLimit: async () => ({ ok: true }) }));
vi.mock("@/lib/botProtection", () => ({ checkShopper: async () => null }));
vi.mock("@/lib/gcal", () => ({ reconciliarEntregasDesde: vi.fn(), sincronizarEntregaEnSegundoPlano: vi.fn() }));
vi.mock("@/lib/direccionServer", () => ({ comprobarDireccion: async () => ({ precision: "exacta", state: "NY", county: "New York County", line1: "", city: "", zip: "", lat: 40.79, lng: -73.94 }), textoDeDireccion: () => "" }));
vi.mock("@/lib/orderNum", () => ({ nextOrderNum: async () => "NAC-MANUAL-TEST" }));
vi.mock("@/lib/backupServer", () => ({ runBackup: async () => ({ state: "ok" }) }));
vi.mock("@/lib/socioApplicationsServer", () => ({ expireSocioEvidence: async () => 0 }));
vi.mock("@/lib/vision", () => ({ textoDeImagen: external.ocr }));
vi.mock("@/lib/push", () => ({ sendAdminPush: vi.fn() }));

const intents = new Map<string, Stripe.PaymentIntent>();
const invoices = new Map<string, Stripe.Invoice>();
const paidAt = 1_789_400_000_000;
let serial = 0;
let db: FirebaseFirestore.Firestore;
let webhook: typeof import("@/app/api/stripe-webhook/route").POST;
let confirm: typeof import("@/app/api/orders/confirm-payment/route").POST;
let verify: typeof import("@/app/api/orders/verify-payment/route").POST;
let adminPayment: typeof import("@/app/api/admin/orders/payment/route").POST;
let manualOrder: typeof import("@/app/api/admin/manual-order/route").POST;
let cancel: typeof import("@/app/api/orders/cancel/route").POST;
let cleanup: typeof import("@/app/api/cron/cleanup-orders/route").GET;
let upload: typeof import("@/app/api/orders/zelle-proof/route").POST;
let syncInvoice: typeof import("../stripeInvoiceSync").syncStripeInvoice;
let referral: typeof import("../referralServer");

const request = (body: unknown, who = "admin") => new Request("http://test/api/test", {
  method: "POST", headers: { Authorization: `Bearer ${who}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
});
const read = async (id: string) => ({ ...(await db.doc(`orders/${id}`).get()).data(), id } as Order);
const key = (identity: string) => createHash("sha256").update(identity).digest("hex");
const markers = async () => (await db.collection("customerFirstPayments").get()).docs.map(doc => doc.data());
const claims = async () => (await db.collection("referralRedemptions").get()).docs.map(doc => doc.data());
const couponUses = async () => (await db.doc("coupons/WELCOME").get()).data()?.usedCount;
const paidIntent = (id: string, orderId: string, over: Partial<Stripe.PaymentIntent> = {}) => ({
  id, status: "succeeded", currency: "usd", amount: 3000, amount_received: 3000,
  latest_charge: "ch_test", metadata: { orderId }, ...over,
} as Stripe.PaymentIntent);
const paidInvoice = (id: string, orderId: string, over: Partial<Stripe.Invoice> = {}) => ({
  id, status: "paid", currency: "usd", amount_due: 3000, amount_paid: 3000, amount_remaining: 0,
  metadata: { orderId }, status_transitions: { paid_at: paidAt / 1000 }, ...over,
} as Stripe.Invoice);
async function seed(over: Partial<Order> = {}) {
  const id = `welcome${++serial}`;
  await db.doc(`orders/${id}`).set({
    orderNum: "NAC-TEST01", userId: "customer", customerName: "Test customer", customerEmail: "customer@example.com",
    status: 0, paymentMethod: "zelle", paymentStatus: "pending", totalCents: 3000, fulfillment: "pickup",
    items: [{ productId: "cf", qty: 1 }], dozens: 1, createdAt: Date.now(), cancelledAt: null,
    ...over,
  });
  return id;
}
async function reserveWelcome(id: string) {
  const order = await read(id);
  const keys = referral.welcomeKeys(order);
  await db.doc(`orders/${id}`).update({ referralClaimKeys: keys, couponCode: "WELCOME", referrerUid: "referrer" });
  await db.doc("coupons/WELCOME").set({ code: "WELCOME", active: true, type: "percent", value: 10, referrerUid: "referrer", usedCount: 1, usageLimit: 100 });
  await Promise.all(keys.map(k => db.doc(`referralRedemptions/${k}`).set({
    orderId: id, couponCode: "WELCOME", state: "reserved", createdAt: Date.now(), confirmedAt: Date.now(),
  })));
  return keys;
}
async function direct(over: Partial<Order> = {}, payment: Partial<Stripe.PaymentIntent> = {}) {
  const id = await seed({ paymentMethod: "card", ...over });
  const pi = paidIntent(`pi_${id}`, id, payment);
  intents.set(pi.id, pi);
  await db.doc(`orders/${id}`).update({ stripePaymentIntentId: pi.id });
  return { id, pi };
}
const event = (pi: Stripe.PaymentIntent, type = "payment_intent.succeeded") => webhook(new Request("http://test/api/stripe-webhook", {
  method: "POST", headers: { "stripe-signature": "valid" }, body: JSON.stringify({ type, created: paidAt / 1000, data: { object: pi } }),
}));
const bank = (id: string, over: Record<string, unknown> = {}) => verify(request({ orderId: id, paid: true, bankConfirmed: true, expectedTotalCents: 3000, proofRevision: null, ...over }));
const cancelRequest = (id: string) => cancel(request({ orderId: id, expectedRefundedCents: 0, cancellationReason: "Requested by customer" }));
const runCleanup = () => cleanup(new Request("http://test/api/cron/cleanup-orders", { headers: { Authorization: "Bearer test-cron" } }));
const createManual = (email: string, paid: boolean) => manualOrder(request({ customerName: "Manual customer", customerEmail: email, items: [{ productId: "cf", qty: 1 }], fulfillment: "pickup", paymentMethod: "cash", paid }));
async function expectFirst(id: string, source: string, amountCents = 3000) {
  const records = await markers();
  expect(records).toHaveLength(2);
  for (const record of records) expect(record).toMatchObject({ orderId: id, source, amountCents });
}

beforeAll(async () => {
  if (!enabled) return;
  process.env.STRIPE_WEBHOOK_SECRET = "test-only-secret";
  process.env.CRON_SECRET = "test-cron";
  process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = "nac.appspot.com";
  db = emulatorDb("welcome-payments");
  referral = await import("../referralServer");
  ({ POST: webhook } = await import("@/app/api/stripe-webhook/route"));
  ({ POST: confirm } = await import("@/app/api/orders/confirm-payment/route"));
  ({ POST: verify } = await import("@/app/api/orders/verify-payment/route"));
  ({ POST: adminPayment } = await import("@/app/api/admin/orders/payment/route"));
  ({ POST: manualOrder } = await import("@/app/api/admin/manual-order/route"));
  ({ POST: cancel } = await import("@/app/api/orders/cancel/route"));
  ({ GET: cleanup } = await import("@/app/api/cron/cleanup-orders/route"));
  ({ POST: upload } = await import("@/app/api/orders/zelle-proof/route"));
  ({ syncStripeInvoice: syncInvoice } = await import("../stripeInvoiceSync"));
});
beforeEach(async () => {
  if (!enabled) return;
  vi.clearAllMocks();
  intents.clear(); invoices.clear();
  external.intent.mockReset().mockImplementation(async (id: string) => {
    const intent = intents.get(id);
    if (!intent) throw new Error("Missing test intent");
    return intent;
  });
  external.invoice.mockReset().mockImplementation(async (id: string) => {
    const invoice = invoices.get(id);
    if (!invoice) throw new Error("Missing test invoice");
    return invoice;
  });
  external.invoicePayments.mockReset().mockImplementation(async ({ invoice }: { invoice: string }) => ({
    data: [{ invoice, status: "paid", currency: "usd", amount_paid: invoices.get(invoice)?.amount_paid,
      payment: { type: "payment_intent", payment_intent: "pi_invoice" } }], has_more: false,
  }));
  external.cancelIntent.mockReset().mockImplementation(async (id: string) => ({ id, status: "canceled" }));
  external.charge.mockReset().mockResolvedValue({ id: "ch_test", paid: true, status: "succeeded", created: paidAt / 1000, balance_transaction: { fee: 117 } });
  external.mail.mockResolvedValue(true);
  external.audit.mockResolvedValue(undefined);
  external.ocr.mockResolvedValue("Zelle\nYou sent $30.00");
  await Promise.all(["orders", "products", "customerFirstPayments", "referralRedemptions", "coupons", "orderNotes", "zelleReceiptClaims"].map(name => db.recursiveDelete(db.collection(name))));
  await db.doc("users/admin").set({ role: "admin" });
  await db.doc("users/referrer").set({ email: "referrer@example.com" });
  await db.doc("config/store").set({ deliveryFeeCents: 0, preordersOpen: true });
  await db.doc("products/cf").set({ id: "cf", nameEs: "Clásicas fresh", nameEn: "Classic", emoji: "🥐", unit: "dozen", priceCents: 3000, dozenPriceCents: 3000, active: true, stock: 9 });
});

describe.skipIf(!enabled)("first confirmed payment across real order routes", () => {
  it("records one irreversible first payment across webhook retries and the browser safety net", async () => {
    const { id, pi } = await direct();
    await reserveWelcome(id);
    const responses = await Promise.all([event(pi), confirm(request({ orderId: id }, "customer")), event(pi)]);
    expect(responses.map(r => r.status)).toEqual([200, 200, 200]);
    await expectFirst(id, "stripe");
    expect(await claims()).toEqual([expect.objectContaining({ orderId: id, state: "consumed" }), expect.objectContaining({ orderId: id, state: "consumed" })]);
    expect((await read(id)).paymentStatus).toBe("paid");
    const original = await markers();
    await event({ ...pi, status: "requires_payment_method" }, "payment_intent.payment_failed");
    await event(pi);
    expect(await markers()).toEqual(original);
    expect(await couponUses()).toBe(1);
    expect(external.mail.mock.calls.length).toBeLessThanOrEqual(1);
  });

  it.each(["webhook", "browser"] as const)("%s counts real partial money without settling the order's full balance", async path => {
    const { id, pi } = await direct({}, { amount_received: 1000 });
    await reserveWelcome(id);
    const response = path === "webhook" ? await event(pi) : await confirm(request({ orderId: id }, "customer"));
    expect(response.status).toBe(200);
    await expectFirst(id, "stripe", 1000);
    expect(await read(id)).toMatchObject({ paymentStatus: "pending", balanceDueCents: 2000 });
    expect(await claims()).toEqual(expect.arrayContaining([expect.objectContaining({ state: "consumed" })]));
    expect(external.mail).not.toHaveBeenCalled();
  });

  it.each(["webhook", "browser"] as const)("%s never treats the nominal intent amount or a failed attempt as money received", async path => {
    for (const payment of [{ amount_received: 0 }, { amount_received: undefined }, { currency: "eur" }, { status: "requires_payment_method", amount_received: 0 }] as Partial<Stripe.PaymentIntent>[]) {
      const { id, pi } = await direct({}, payment);
      if (path === "webhook") await event(pi, pi.status === "succeeded" ? "payment_intent.succeeded" : "payment_intent.payment_failed");
      else await confirm(request({ orderId: id }, "customer"));
      expect(await markers()).toEqual([]);
      expect((await read(id)).paymentStatus).not.toBe("paid");
      expect((await referral.checkReferral("referrer", { uid: "customer", email: "customer@example.com" })).reason).toBeNull();
    }
  });

  it("the browser safety net rejects a successful intent with a different reference", async () => {
    const { id, pi } = await direct();
    external.intent.mockResolvedValueOnce({ ...pi, id: "pi_unrelated" });
    expect(await (await confirm(request({ orderId: id }, "customer"))).json()).toMatchObject({ paid: false });
    expect((await read(id)).paymentStatus).toBe("pending");
    expect(await markers()).toEqual([]);
  });

  it("keeps the payment fact without reopening an order cancelled during the browser lookup", async () => {
    const { id, pi } = await direct();
    external.intent.mockImplementationOnce(async () => {
      await db.doc(`orders/${id}`).update({ cancelledAt: 123 });
      return pi;
    });
    expect(await (await confirm(request({ orderId: id }, "customer"))).json()).toMatchObject({ paid: false });
    await expectFirst(id, "stripe");
    expect(await read(id)).toMatchObject({ cancelledAt: 123, paymentStatus: "pending" });
    expect(external.mail).not.toHaveBeenCalled();
  });

  it.each(["stripe", "external"] as const)("counts a positive %s invoice, including an amount below the current order total", async source => {
    const id = await seed({ totalCents: 5000 });
    const invoiceId = `in_test${serial}`;
    await db.doc(`orders/${id}`).update({ stripeInvoiceId: invoiceId, stripeInvoiceStatus: "open" });
    invoices.set(invoiceId, paidInvoice(invoiceId, id));
    intents.set("pi_invoice", paidIntent("pi_invoice", id));
    if (source === "external") external.invoicePayments.mockResolvedValue({ data: [], has_more: false });
    await syncInvoice(invoiceId);
    await expectFirst(id, source === "external" ? "manual" : "stripe");
    expect(await read(id)).toMatchObject({ stripeInvoicePaymentSource: source, paymentStatus: "pending", balanceDueCents: 2000 });
  });

  it("counts Stripe's confirmed paid invoice when its refund channel requires separate review", async () => {
    const id = await seed();
    const invoiceId = `in_test${serial}`;
    await db.doc(`orders/${id}`).update({ stripeInvoiceId: invoiceId, stripeInvoiceStatus: "open" });
    invoices.set(invoiceId, paidInvoice(invoiceId, id));
    external.invoicePayments.mockResolvedValue({ data: [], has_more: true });
    await syncInvoice(invoiceId);
    await expectFirst(id, "stripe");
    expect(await read(id)).toMatchObject({ stripeInvoicePaymentSource: "unknown", paymentStatus: "paid" });
  });

  it.each([{ amount_paid: 0 }, { currency: "eur" }, { amount_remaining: 500 }])("does not consume for a zero or inconsistent invoice: %s", async over => {
    const id = await seed();
    const invoiceId = `in_test${serial}`;
    await db.doc(`orders/${id}`).update({ stripeInvoiceId: invoiceId, stripeInvoiceStatus: "open" });
    invoices.set(invoiceId, paidInvoice(invoiceId, id, over));
    await syncInvoice(invoiceId);
    expect(await markers()).toEqual([]);
  });

  it("uploading and reading a Zelle proof keeps the welcome reservation unconsumed", async () => {
    const id = await seed();
    await reserveWelcome(id);
    const object = `zelle-proofs/customer/${id}/comprobante.jpg`;
    const url = `https://firebasestorage.googleapis.com/v0/b/nac.appspot.com/o/${encodeURIComponent(object)}?alt=media&token=test-only`;
    const response = await upload(request({ orderId: id, url, sha256: "a".repeat(64) }, "customer"));
    expect(response.status).toBe(200);
    expect((await read(id)).paymentStatus).toBe("pending");
    expect(await markers()).toEqual([]);
    expect(await claims()).toEqual([expect.objectContaining({ state: "reserved" }), expect.objectContaining({ state: "reserved" })]);
  });

  it("only an explicit bank confirmation consumes Zelle, once, and unverify preserves the history", async () => {
    const id = await seed();
    await reserveWelcome(id);
    expect((await bank(id, { bankConfirmed: false })).status).toBe(400);
    expect((await bank(id, { expectedTotalCents: 3100 })).status).toBe(409);
    expect(await markers()).toEqual([]);
    expect((await Promise.all([bank(id), bank(id)])).map(r => r.status)).toEqual([200, 200]);
    await expectFirst(id, "manual");
    expect(external.mail).toHaveBeenCalledTimes(1);
    const first = await markers();
    expect((await bank(id, { paid: false })).status).toBe(200);
    expect((await read(id)).paymentStatus).toBe("pending");
    expect(await markers()).toEqual(first);
    await cancelRequest(id);
    expect(await claims()).toEqual([expect.objectContaining({ state: "consumed" }), expect.objectContaining({ state: "consumed" })]);
    expect(await couponUses()).toBe(1);
  });

  it.each(["bank", "admin"] as const)("preserves legacy paid evidence before %s reverses the payment status", async path => {
    const id = await seed({ paymentStatus: "paid", paidAt, chargedCents: 3500 });
    const response = path === "bank"
      ? await bank(id, { paid: false }) : await adminPayment(request({ orderId: id, paymentStatus: "pending" }));
    expect(response.status).toBe(200);
    await expectFirst(id, "legacy", 3500);
    expect(await read(id)).toMatchObject({ paymentStatus: "pending", paidAt: null });
    expect((await markers())[0].paidAt).toBe(paidAt);
    expect((await referral.checkReferral("referrer", { uid: "customer", email: "customer@example.com" })).reason).toContain("primer pago");
  });

  it("manual payment confirmation, not a tip edit, records the first payment and keeps it after a refund", async () => {
    const id = await seed({ paymentMethod: "cash" });
    await reserveWelcome(id);
    await adminPayment(request({ orderId: id, tipCents: 100 }));
    expect(await markers()).toEqual([]);
    expect((await adminPayment(request({ orderId: id, paymentStatus: "paid" }))).status).toBe(200);
    await expectFirst(id, "manual");
    const first = await markers();
    expect((await cancelRequest(id)).status).toBe(200);
    expect((await read(id)).paymentStatus).toBe("refunded");
    expect(await markers()).toEqual(first);
    expect(await couponUses()).toBe(1);
  });

  it.each(["bank", "admin"] as const)("a zero-total %s confirmation is not a first payment", async path => {
    const id = await seed({ totalCents: 0 });
    const response = path === "bank"
      ? await bank(id, { expectedTotalCents: 0 }) : await adminPayment(request({ orderId: id, paymentStatus: "paid" }));
    expect(response.status).toBe(200);
    expect(await markers()).toEqual([]);
  });

  it("paid manual orders use independent normalized email identities, never the shared manual UID", async () => {
    const first = await (await createManual("FIRST@EXAMPLE.COM", true)).json();
    const second = await (await createManual("second@example.com", true)).json();
    const unpaid = await (await createManual("unpaid@example.com", false)).json();
    expect((await read(first.orderId)).paymentStatus).toBe("paid");
    expect((await read(second.orderId)).paymentStatus).toBe("paid");
    expect((await read(unpaid.orderId)).paymentStatus).toBe("pending");
    expect(await markers()).toHaveLength(2);
    expect((await db.doc(`customerFirstPayments/${key("email:first@example.com")}`).get()).data()?.orderId).toBe(first.orderId);
    expect((await db.doc(`customerFirstPayments/${key("email:second@example.com")}`).get()).data()?.orderId).toBe(second.orderId);
    expect((await db.doc(`customerFirstPayments/${key("uid:manual")}`).get()).exists).toBe(false);
    expect((await db.doc(`customerFirstPayments/${key("email:unpaid@example.com")}`).get()).exists).toBe(false);
  });

  it("a failed manual-order commit writes neither the order nor its first-payment record", async () => {
    const original = db.runTransaction.bind(db);
    const spy = vi.spyOn(db, "runTransaction").mockImplementationOnce((handler: (tx: FirebaseFirestore.Transaction) => Promise<unknown>) => original(async tx => {
      await handler(tx);
      throw new Error("test transaction aborted before commit");
    }) as never);
    try {
      await expect(createManual("atomic@example.com", true)).rejects.toThrow("test transaction aborted");
      expect((await db.collection("orders").get()).empty).toBe(true);
      expect(await markers()).toEqual([]);
    } finally { spy.mockRestore(); }
  });

  it("admin cancellation and expiry return the same unpaid reservation and stock only once", async () => {
    const id = await seed({ createdAt: Date.now() - 49 * 60 * 60_000 });
    await reserveWelcome(id);
    const responses = await Promise.all([cancelRequest(id), runCleanup()]);
    expect(responses.map(r => r.status)).toEqual([200, 200]);
    expect((await read(id)).cancelledAt).toBeGreaterThan(0);
    expect(await claims()).toEqual([]);
    expect(await couponUses()).toBe(0);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
    expect(await markers()).toEqual([]);
    expect((await referral.checkReferral("referrer", { uid: "customer", email: "customer@example.com" })).reason).toBeNull();
  });

  it("does not release the welcome reservation when a pending Stripe cancellation fails", async () => {
    const { id } = await direct();
    await reserveWelcome(id);
    external.cancelIntent.mockRejectedValueOnce(new Error("The test intent may already be paid"));
    expect((await cancelRequest(id)).status).toBe(409);
    expect(await claims()).toHaveLength(2);
    expect(await couponUses()).toBe(1);
    expect((await read(id)).cancelledAt).toBeNull();
  });

  it("cancelling an old unpaid order never releases another order's newer welcome claim", async () => {
    const old = await seed();
    await reserveWelcome(old);
    const current = await seed();
    await reserveWelcome(current);
    expect((await cancelRequest(old)).status).toBe(200);
    expect(await claims()).toEqual([expect.objectContaining({ orderId: current }), expect.objectContaining({ orderId: current })]);
    expect(await couponUses()).toBe(1);
  });

  it("honors an existing welcome quote if another normal order pays first, without consuming it twice", async () => {
    const discounted = await direct({ totalCents: 2700 }, { amount: 2700, amount_received: 2700 });
    await reserveWelcome(discounted.id);
    const normal = await direct();
    await event(normal.pi);
    await expectFirst(normal.id, "stripe");
    expect(await claims()).toEqual([expect.objectContaining({ orderId: discounted.id, state: "reserved" }), expect.objectContaining({ orderId: discounted.id, state: "reserved" })]);
    const first = await markers();
    await event(discounted.pi);
    expect(await markers()).toEqual(first);
    expect(await read(discounted.id)).toMatchObject({ totalCents: 2700, paymentStatus: "paid" });
    expect(await claims()).toEqual([expect.objectContaining({ state: "consumed" }), expect.objectContaining({ state: "consumed" })]);
    expect(await couponUses()).toBe(1);
  });
});

