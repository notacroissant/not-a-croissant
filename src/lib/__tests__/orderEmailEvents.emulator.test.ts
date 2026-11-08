import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
import type { Order } from "../types";
vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const flags = vi.hoisted(() => ({ disabled: false }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("order-emails"), verifyBearer: async () => ({ uid: "customer" }) }));
vi.mock("@/lib/guest", () => ({ guestLinkForEmail: async () => null }));
vi.mock("@/lib/correosServer", () => ({ correoApagado: async () => flags.disabled }));
vi.mock("@/lib/notifyError", () => ({ notifyError: vi.fn(async () => {}) }));
vi.mock("@/lib/paymentPush", () => ({ notifyAdminPayment: vi.fn(async () => {}) }));
vi.mock("@/lib/orderSms", () => ({ sendOrderSms: vi.fn(async () => {}) }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "test", rateLimit: async () => ({ ok: true }) }));
vi.mock("@/lib/stripeInvoiceSync", () => ({ syncStripeInvoice: vi.fn(), syncInvoiceForPaymentIntent: async () => false }));
vi.mock("@/lib/stripeInvoice", () => ({ stripeFeeOf: async () => 100 }));
vi.mock("@/lib/stripePaymentDate", () => ({ stripePaymentDate: async () => Date.now() }));
vi.mock("@/lib/stripe", () => ({ stripe: { webhooks: { constructEvent: (raw: string) => JSON.parse(raw) } } }));

let db: FirebaseFirestore.Firestore;
let events: typeof import("../orderEmailEvents"), deliveries: typeof import("../emailDelivery"), stock: typeof import("../stock");
let webhook: typeof import("@/app/api/stripe-webhook/route").POST, confirm: typeof import("@/app/api/orders/confirm-payment/route").POST;
const seed = async (id: string, over: Partial<Order> = {}) => {
  const order = { id, userId: "customer", customerEmail: "customer@example.invalid", orderNum: `NAC-${id}`, locale: "en", items: [],
    status: 0, paymentStatus: "pending", totalCents: 3000, paymentMethod: "card", fulfillment: "pickup", createdAt: Date.now(), ...over } as Order;
  await db.doc(`orders/${id}`).set(order); return order;
};
const paid = (id: string, amount = 3000) => webhook(new Request("http://local/api/stripe-webhook", { method: "POST", headers: { "stripe-signature": "synthetic" }, body: JSON.stringify({ type: "payment_intent.succeeded", created: Math.floor(Date.now() / 1000), data: { object: { id: `pi_${id}`, currency: "usd", amount_received: amount, metadata: { orderId: id } } } }) }));
beforeAll(async () => {
  if (!enabled) return;
  db = emulatorDb("order-emails");
  events = await import("../orderEmailEvents"); deliveries = await import("../emailDelivery"); stock = await import("../stock");
  ({ POST: webhook } = await import("@/app/api/stripe-webhook/route")); ({ POST: confirm } = await import("@/app/api/orders/confirm-payment/route"));
});
beforeEach(async () => {
  if (!enabled) return;
  for (const collection of await db.listCollections()) await db.recursiveDelete(collection);
  flags.disabled = false;
  vi.stubEnv("RESEND_API_KEY", "synthetic"); vi.stubEnv("RESEND_FROM", "noreply@example.invalid"); vi.stubEnv("STRIPE_WEBHOOK_SECRET", "synthetic");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "synthetic-message" }))));
});
afterAll(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe.skipIf(!enabled)("durable payment and expiration notifications", () => {
  it("ignores a delayed failure from the old intent after changing payment method", async () => {
    await seed("switched", { paymentMethod: "zelle", stripePaymentIntentId: null });
    const response = await webhook(new Request("http://local/api/stripe-webhook", { method: "POST", headers: { "stripe-signature": "synthetic" }, body: JSON.stringify({
      type: "payment_intent.payment_failed", data: { object: { id: "pi_old", metadata: { orderId: "switched" } } },
    }) }));
    expect(response.status).toBe(200);
    expect((await db.doc("orders/switched").get()).data()).toMatchObject({ paymentMethod: "zelle", paymentStatus: "pending", stripePaymentIntentId: null });
  });
  it("sends once when Stripe confirms first, without any browser callback; later callbacks and retries cannot duplicate it", async () => {
    await seed("paid");
    const responses = await Promise.all([paid("paid"), paid("paid"), paid("paid")]);
    expect(responses.every(r => r.status === 200)).toBe(true);
    const browser = await confirm(new Request("http://local/api/orders/confirm-payment", { method: "POST", headers: { Authorization: "Bearer synthetic" }, body: JSON.stringify({ orderId: "paid" }) }));
    expect(browser.status).toBe(200); expect(fetch).toHaveBeenCalledTimes(1);
    const row = (await deliveries.emailRows("paid"))[0]; expect(row.status).toBe("sent"); expect(row.subject).toContain("Payment confirmed");
  });
  it("never confirms an insufficient, cancelled or refunded payment by email", async () => {
    await seed("partial"); await paid("partial", 1000);
    await seed("cancelled", { cancelledAt: Date.now() }); await paid("cancelled");
    await seed("refunded", { paymentStatus: "refunded" }); await paid("refunded");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("recovers an event saved with the order when the original process never reached the sender", async () => {
    const order = await seed("crash");
    await db.runTransaction(async tx => { tx.update(db.doc("orders/crash"), { paymentStatus: "paid" }); events.queueOrderEmail(tx, order, "payment-confirmed"); });
    expect(fetch).not.toHaveBeenCalled(); await events.retryOrderEmails();
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("records expiry with stock restoration and sends a clear cancellation, never a request to pay a cancelled order", async () => {
    await seed("expired", { paymentMethod: "zelle", createdAt: Date.now() - 50 * 3_600_000 });
    const cancel = () => stock.cancelOrderAndRestoreStock("expired", { canCancel: o => stock.canExpireUnpaidOrder(o, Date.now() - 48 * 3_600_000), notifyExpiry: true });
    const results = await Promise.all([cancel(), cancel()]); expect(results.filter(r => r.state === "cancelled")).toHaveLength(1);
    await Promise.all([events.dispatchOrderEmail("expired", "unpaid-expired"), events.retryOrderEmails()]);
    expect(fetch).toHaveBeenCalledOnce();
    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(payload.text).toContain("Please do not pay this cancelled order"); expect(payload.reply_to).toBe("orders@notacroissant.com");
  });
  it("includes the Bake at Home link once for a paid frozen cart, including webhook retries", async () => {
    await seed("frozen", { items: [{ productId: "cz", name: "Classic frozen", emoji: "❄️",
      unit: "dozen", qty: 1, unitPriceCents: 3000, lineTotalCents: 3000 }] });
    const responses = await Promise.all([paid("frozen"), paid("frozen")]);
    expect(responses.every(r => r.status === 200)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(payload.text).toContain("https://www.notacroissant.com/bake-at-home?lang=en");
    const saved = (await db.doc(`orderEmailEvents/${events.orderEmailEventId("frozen", "payment-confirmed")}`).get()).data();
    expect(saved?.hasFrozenClassics).toBe(true);
  });

  it("never includes the guide link in a paid fresh-only cart", async () => {
    await seed("fresh", { items: [{ productId: "cf", name: "Classic fresh", emoji: "🥐",
      unit: "dozen", qty: 1, unitPriceCents: 3000, lineTotalCents: 3000 }] });
    await paid("fresh");
    expect(fetch).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(payload.text).not.toContain("/bake-at-home");
  });

  it("keeps uncertain sends visible and never retries them after provider deduplication expires", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("synthetic timeout"));
    await seed("uncertain"); await paid("uncertain");
    const row = (await deliveries.emailRows("uncertain"))[0];
    await db.doc(`emailDeliveries/${row.id}`).update({ firstAttemptAt: Date.now() - 25 * 3_600_000 });
    const event = db.doc(`orderEmailEvents/${events.orderEmailEventId("uncertain", "payment-confirmed")}`);
    await event.update({ nextAttemptAt: 0 }); await events.retryOrderEmails();
    expect(fetch).toHaveBeenCalledOnce(); expect((await event.get()).data()?.status).toBe("needs-review");
  });
  it("respects an explicitly disabled email and does not repeatedly queue it", async () => {
    flags.disabled = true; await seed("disabled"); await paid("disabled");
    expect(fetch).not.toHaveBeenCalled();
    expect((await db.doc(`orderEmailEvents/${events.orderEmailEventId("disabled", "payment-confirmed")}`).get()).data()?.status).toBe("disabled");
  });
});
