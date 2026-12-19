import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("This test requires the Firestore emulator");
    const app = getApps().find((a) => a.name === "reservation-test")
      ?? initializeApp({ projectId: "demo-nac-reservation" }, "reservation-test");
    return getFirestore(app);
  },
  adminAuth: () => ({ getUser: async (uid: string) => uid.startsWith("guest_")
    ? { disabled: false, providerData: [] }
    : { email: "test@example.com", emailVerified: true, providerData: [{ providerId: "password" }] } }),
  verifyBearer: async (header: string | null) => header?.startsWith("Bearer ")
    ? { uid: header.slice(7), email: "test@example.com", name: header.slice(7) === "renamed-customer" ? "Old token name" : undefined, email_verified: false, guest: header.slice(7).startsWith("guest_") } : null,
}));
const external = vi.hoisted(() => ({
  mail: vi.fn(async (_args?: Record<string, unknown>) => true), limit: vi.fn(async (_key: string) => ({ ok: true, retryAfterSec: 60 })),
  create: vi.fn(), cancel: vi.fn(async () => ({})),
}));
vi.mock("@/lib/direccionServer", () => ({ comprobarDireccion: async () => ({ precision: "exacta", state: "NY", borough: "Manhattan", county: "New York County", line1: "", city: "", zip: "", lat: 40.79, lng: -73.94 }), textoDeDireccion: () => "test-address" }));
vi.mock("@/lib/stripe", () => ({ stripe: { paymentIntents: { create: external.create, cancel: external.cancel } } }));
vi.mock("@/lib/email", () => ({
  sendEmail: external.mail,
  orderConfirmationEmail: () => ({ subject: "", body: "" }),
  newOrderAdminEmail: () => ({ subject: "", body: "" }),
}));
vi.mock("@/lib/correosServer", () => ({ destinatariosDeAvisos: async () => [] }));
vi.mock("@/lib/push", () => ({ sendAdminPush: vi.fn(async () => {}) }));
vi.mock("@/lib/gcal", () => ({ sincronizarEntregaEnSegundoPlano: vi.fn() }));
vi.mock("@/lib/notifyError", () => ({ notifyError: vi.fn(async () => {}) }));
vi.mock("@/lib/rateLimit", () => ({
  rateLimit: external.limit, clientIp: () => "127.0.0.1", tooManyRequests: () => new Response("Limited", { status: 429 }),
}));

let db: FirebaseFirestore.Firestore;
let POST: (req: Request) => Promise<Response>;
const DAY = "2099-03-10";
const request = (uid: string, extra: Record<string, unknown> = {}) => POST(new Request("http://test/api/orders", {
  method: "POST", headers: { Authorization: `Bearer ${uid}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    items: [{ productId: "cf", qty: 1 }], fulfillment: "pickup", pickupDate: DAY, paymentMethod: "zelle", customerPhone: "2125550100", ...extra,
  }),
}));

beforeAll(async () => {
  if (!emulator) return;
  db = (await import("../firebase/admin")).adminDb();
  ({ POST } = await import("@/app/api/orders/route"));
});
beforeEach(async () => {
  if (!emulator) return;
  for (const collection of ["orders", "counters", "products", "coupons", "orderNums", "orderRequests", "emailDeliveries", "memberships", "referralRedemptions", "customerFirstPayments", "promotionCustomerUses", "guestPromotionChallenges", "guestPromotionIdentities"]) {
    const docs = await db.collection(collection).get();
    await Promise.all(docs.docs.map((d) => d.ref.delete()));
  }
  await db.doc("config/store").set({ preordersOpen: true, maxDozensPerDay: 2, blockedDates: [] });
  await db.doc("products/cf").set({ active: true, stock: 10, priceCents: 3000 });
  external.mail.mockReset().mockResolvedValue(true);
  external.limit.mockReset().mockResolvedValue({ ok: true, retryAfterSec: 60 });
  external.create.mockReset();
  external.cancel.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe.skipIf(!emulator)("order reservation through the public order API", () => {
  async function combinedCoupon(extra: Record<string, unknown> = {}) {
    await db.doc("config/store").update({ maxDozensPerDay: 0 });
    await db.doc("coupons/FIRST5").set({ active: true, type: "fixed", value: 500, usedCount: 0, usageLimit: 20, gifts: [{ productId: "cf", units: 1 }], ...extra });
  }

  async function payPromotion(orderId: string) {
    const { prepareFirstPayment } = await import("../referralServer");
    await db.runTransaction(async tx => {
      const ref = db.doc(`orders/${orderId}`), snap = await tx.get(ref);
      const order = { ...snap.data(), id: orderId };
      const apply = await prepareFirstPayment(tx, order, { amountCents: snap.data()!.totalCents, paidAt: Date.now(), source: "manual" });
      tx.update(ref, { paymentStatus: "paid", chargedCents: snap.data()!.totalCents, paidAt: Date.now() }); apply();
    });
  }

  async function proveGuest(uid: string, email = "guest-coupon@example.test") {
    await db.doc(`users/${uid}`).set({ guest: true, role: "customer", name: "Guest", email: "", guestContactEmail: email });
    const { sendGuestPromotionCode, verifyGuestPromotionCode } = await import("../guestPromotionVerification");
    const challenge = await sendGuestPromotionCode(uid, "en");
    const code = String(external.mail.mock.calls.at(-1)![0]!.body).match(/<strong>(\d{6})<\/strong>/)![1];
    await verifyGuestPromotionCode(uid, challenge.challengeId, code);
  }

  it("enforces account-only promotions against direct guest orders, even with a valid email proof", async () => {
    await combinedCoupon({ requireAccount: true });
    await proveGuest("guest_account_only");
    const blocked = await request("guest_account_only", { requestId: "account-only-guest-123456", couponCode: "FIRST5" });
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toMatchObject({ requiresAccount: true });
    expect((await db.collection("orders").get()).size).toBe(0);
    expect((await db.doc("coupons/FIRST5").get()).data()?.usedCount).toBe(0);
    expect((await request("registered_account", { requestId: "account-only-registered-123456", couponCode: "FIRST5" })).status).toBe(200);
    await db.doc("coupons/FIRST5").update({ requireAccount: false });
    expect((await request("guest_account_only", { requestId: "account-optional-guest-123456", couponCode: "FIRST5" })).status).toBe(200);
  });

  it("rejects an unverified guest, then reserves a verified promotion without granting access to another guest's orders", async () => {
    await combinedCoupon({ perCustomerLimit: 1 });
    await db.doc("users/guest_coupon").set({ guest: true, role: "customer", name: "Guest", guestContactEmail: "guest-coupon@example.test" });
    const failed = await request("guest_coupon", { requestId: "guest-unverified-123456", couponCode: "FIRST5" });
    expect(failed.status).toBe(400);
    expect(await failed.json()).toMatchObject({ requiresEmailVerification: true });
    expect((await db.collection("orders").get()).size).toBe(0);
    expect((await db.doc("coupons/FIRST5").get()).data()?.usedCount).toBe(0);
    await proveGuest("guest_coupon");
    const success = await request("guest_coupon", { requestId: "guest-verified-123456", couponCode: "FIRST5" });
    expect(success.status).toBe(200);
    const result = await success.json();
    expect((await db.doc(`orders/${result.orderId}`).get()).data()).toMatchObject({ userId: "guest_coupon", customerEmail: "guest-coupon@example.test", totalCents: 2500 });
    // A different verified session shares the email quota, but never receives
    // the old session's private order identifier as a recovery shortcut.
    await proveGuest("guest_coupon_other");
    const blocked = await request("guest_coupon_other", { requestId: "guest-other-123456", couponCode: "FIRST5" });
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).not.toHaveProperty("pendingOrderId");
    expect((await db.collection("orders").get()).size).toBe(1);
  });

  it("serializes concurrent verified guest sessions against the same email promotion limit", async () => {
    await combinedCoupon({ perCustomerLimit: 1 });
    await proveGuest("guest_race_one"); await proveGuest("guest_race_two");
    const responses = await Promise.all(["one", "two"].map(id => request(`guest_race_${id}`, { requestId: `guest-race-${id}-123456`, couponCode: "FIRST5" })));
    expect(responses.map(r => r.status).sort()).toEqual([200, 400]);
    expect((await db.collection("orders").get()).size).toBe(1);
    expect((await db.doc("coupons/FIRST5").get()).data()?.usedCount).toBe(1);
  });

  it("consumes an email challenge once even with simultaneous verification requests", async () => {
    const uid = "guest_parallel_code";
    await db.doc(`users/${uid}`).set({ guest: true, role: "customer", name: "Guest", guestContactEmail: "parallel@example.test" });
    const { sendGuestPromotionCode, verifyGuestPromotionCode } = await import("../guestPromotionVerification");
    const challenge = await sendGuestPromotionCode(uid, "en");
    const code = String(external.mail.mock.calls.at(-1)![0]!.body).match(/<strong>(\d{6})<\/strong>/)![1];
    const results = await Promise.allSettled([1, 2].map(() => verifyGuestPromotionCode(uid, challenge.challengeId, code)));
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter(r => r.status === "rejected")).toHaveLength(1);
  });

  it("gives one welcome gift but keeps $5 off pending and subsequent paid purchases", async () => {
    await combinedCoupon({ giftsFirstPurchaseOnly: true });
    const first = await (await request("repeat-buyer", { requestId: "recurring-first-123456", couponCode: "FIRST5" })).json();
    const saved = (await db.doc(`orders/${first.orderId}`).get()).data()!;
    expect(saved).toMatchObject({ discountCents: 500, totalCents: 2500 });
    expect(saved.items.filter((i: { promotionGift?: boolean }) => i.promotionGift)).toHaveLength(1);
    const pending = await (await request("repeat-buyer", { requestId: "recurring-pending-123456", couponCode: "FIRST5" })).json();
    expect(pending.totalCents).toBe(2500);
    expect((await db.doc(`orders/${pending.orderId}`).get()).data()!.items).toHaveLength(1);
    await payPromotion(first.orderId);
    const next = await (await request("repeat-buyer", { requestId: "recurring-next-123456", couponCode: "FIRST5" })).json();
    expect(next.totalCents).toBe(2500);
    expect((await db.doc(`orders/${next.orderId}`).get()).data()!.items).toHaveLength(1);
    expect((await db.doc("coupons/FIRST5").get()).data()?.usedCount).toBe(3);
  });

  it("releases the unpaid welcome gift on cancellation without disabling the recurring discount", async () => {
    await combinedCoupon({ giftsFirstPurchaseOnly: true });
    const first = await (await request("repeat-cancel", { requestId: "recurring-cancel-123456", couponCode: "FIRST5" })).json();
    const { cancelOrderAndRestoreStock } = await import("../stock");
    await cancelOrderAndRestoreStock(first.orderId, { canCancel: () => true });
    const next = await (await request("repeat-cancel", { requestId: "recurring-replace-123456", couponCode: "FIRST5" })).json();
    const saved = (await db.doc(`orders/${next.orderId}`).get()).data()!;
    expect(saved.totalCents).toBe(2500);
    expect(saved.items.filter((i: { promotionGift?: boolean }) => i.promotionGift)).toHaveLength(1);
  });

  it("also reserves customer limits when only the gift is first-purchase restricted", async () => {
    await combinedCoupon({ giftsFirstPurchaseOnly: true, perCustomerLimit: 2 });
    const first = await (await request("repeat-limit", { requestId: "recurring-limit-one-123456", couponCode: "FIRST5" })).json();
    const second = await (await request("repeat-limit", { requestId: "recurring-limit-two-123456", couponCode: "FIRST5" })).json();
    expect(first.totalCents).toBe(2500); expect(second.totalCents).toBe(2500);
    const blocked = await request("repeat-limit", { requestId: "recurring-limit-three-123456", couponCode: "FIRST5" });
    expect(blocked.status).toBe(400);
    expect((await blocked.json()).error).toContain("reservada en tus pedidos pendientes");
    await payPromotion(first.orderId); await payPromotion(second.orderId);
    expect((await request("repeat-limit", { requestId: "recurring-limit-four-123456", couponCode: "FIRST5" })).status).toBe(400);
  });

  it("gives only one welcome gift to simultaneous discounted orders", async () => {
    await combinedCoupon({ giftsFirstPurchaseOnly: true });
    const responses = await Promise.all([1, 2].map(n => request("repeat-concurrent", { requestId: `recurring-concurrent-123456-${n}`, couponCode: "FIRST5" })));
    expect(responses.map(r => r.status)).toEqual([200, 200]);
    const results = await Promise.all(responses.map(r => r.json()));
    const orders = await Promise.all(results.map(r => db.doc(`orders/${r.orderId}`).get()));
    expect(orders.every(o => o.data()!.totalCents === 2500)).toBe(true);
    expect(orders.reduce((n, o) => n + o.data()!.items.filter((i: { promotionGift?: boolean }) => i.promotionGift).length, 0)).toBe(1);
  });

  it("releases an orphaned welcome gift and customer quota without decrementing total uses twice", async () => {
    await combinedCoupon({ giftsFirstPurchaseOnly: true, perCustomerLimit: 1 });
    const first = await (await request("repeat-orphan", { requestId: "recurring-orphan-123456", couponCode: "FIRST5" })).json();
    // Represent a crashed preparation: identity/quota markers persist but no
    // durable order or response exists, and the worker's lease has expired.
    await db.doc(`orders/${first.orderId}`).delete();
    await db.doc("products/cf").update({ stock: 10 });
    const attempts = await db.collection("orderRequests").get();
    const orphan = attempts.docs.find(d => d.data().orderId === first.orderId)!;
    await orphan.ref.update({ response: null, status: 0, leaseUntil: 0, couponCode: "FIRST5" });
    const replacement = await request("repeat-orphan", { requestId: "recurring-orphan-replace-123456", couponCode: "FIRST5" });
    expect(replacement.status, JSON.stringify(await replacement.clone().json())).toBe(200);
    expect((await db.doc("coupons/FIRST5").get()).data()?.usedCount).toBe(1);
    expect((await orphan.ref.get()).data()?.status).toBe(409);
  });

  it("reserves $5 plus one classic, replays once, and consumes first-purchase eligibility only at payment", async () => {
    await combinedCoupon({ firstPurchaseOnly: true });
    const extra = { requestId: "combined-first-purchase-12345", couponCode: "FIRST5" };
    const response = await request("combo-person", extra);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.totalCents).toBe(2500);
    const saved = (await db.doc(`orders/${result.orderId}`).get()).data()!;
    expect(saved.items).toHaveLength(2);
    expect(saved.items[1]).toMatchObject({ productId: "cf", qty: 1 / 12, giftUnits: 1, promotionGift: true, lineTotalCents: 0 });
    expect((await db.doc("products/cf").get()).data()?.stock).toBeCloseTo(10 - 13 / 12);
    expect((await db.collection("customerFirstPayments").get()).empty).toBe(true);
    await db.doc("coupons/FIRST5").update({ value: 900, gifts: [{ productId: "cf", units: 10 }], active: false });
    expect(await (await request("combo-person", extra)).json()).toEqual(result);
    expect((await db.doc("coupons/FIRST5").get()).data()?.usedCount).toBe(1);
    await db.doc("coupons/FIRST5").update({ active: true });
    const pending = await request("combo-person", { ...extra, requestId: "combined-another-order-12345" });
    expect(pending.status).toBe(409);
    expect((await pending.json()).pendingOrderId).toBe(result.orderId);
    await payPromotion(result.orderId);
    expect((await db.collection("customerFirstPayments").get()).size).toBe(2);
    expect((await request("combo-person", { ...extra, requestId: "combined-after-payment-12345" })).status).toBe(400);
  });

  it("rejects a promised gift without stock and releases all reservations", async () => {
    await combinedCoupon({ firstPurchaseOnly: true });
    await db.doc("products/cf").update({ stock: 1 });
    const response = await request("gift-no-stock", { requestId: "gift-stock-failure-123456", couponCode: "FIRST5" });
    expect(response.status).toBe(409);
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(1);
    expect((await db.doc("coupons/FIRST5").get()).data()?.usedCount).toBe(0);
    expect((await db.collection("referralRedemptions").get()).empty).toBe(true);
  });

  it("cancels an unpaid gift order once, returns its physical stock, and keeps first purchase available", async () => {
    await combinedCoupon({ firstPurchaseOnly: true });
    const result = await (await request("gift-cancel", { requestId: "gift-cancel-first-123456", couponCode: "FIRST5" })).json();
    const { cancelOrderAndRestoreStock } = await import("../stock");
    expect((await cancelOrderAndRestoreStock(result.orderId, { canCancel: () => true })).state).toBe("cancelled");
    expect((await cancelOrderAndRestoreStock(result.orderId, { canCancel: () => true })).state).toBe("already-cancelled");
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
    expect((await db.doc("coupons/FIRST5").get()).data()?.usedCount).toBe(0);
    expect((await request("gift-cancel", { requestId: "gift-cancel-second-123456", couponCode: "FIRST5" })).status).toBe(200);
  });

  it("serializes per-customer limits and consumes paid uses once across repeated payment events", async () => {
    await combinedCoupon({ type: "none", value: 0, perCustomerLimit: 2 });
    const responses = await Promise.all([1, 2, 3].map(n => request("gift-limit", { requestId: `gift-limit-concurrent-12345-${n}`, couponCode: "FIRST5" })));
    expect(responses.filter(r => r.status === 200)).toHaveLength(2);
    const orders = await Promise.all(responses.filter(r => r.status === 200).map(r => r.json()));
    await payPromotion(orders[0].orderId);
    await payPromotion(orders[0].orderId);
    for (const marker of (await db.collection("promotionCustomerUses").get()).docs) expect(marker.data().consumedCount).toBe(1);
    const { cancelOrderAndRestoreStock } = await import("../stock");
    await cancelOrderAndRestoreStock(orders[1].orderId, { canCancel: () => true });
    const replacement = await request("gift-limit", { requestId: "gift-limit-replacement-123456", couponCode: "FIRST5" });
    expect(replacement.status).toBe(200);
    await payPromotion((await replacement.json()).orderId);
    expect((await request("gift-limit", { requestId: "gift-limit-after-two-paid-12345", couponCode: "FIRST5" })).status).toBe(400);
    for (const marker of (await db.collection("promotionCustomerUses").get()).docs) expect(marker.data()).toMatchObject({ consumedCount: 2, pendingOrderIds: [] });
  });

  it("does not let gifts satisfy the paid-cart minimum or accept client-forged free prices", async () => {
    await combinedCoupon({ gifts: [{ productId: "cf", units: 6 }], minCents: 3000 });
    expect((await request("gift-cart-min", { requestId: "gift-cart-minimum-123456", couponCode: "FIRST5", items: [{ productId: "cf", qty: 0.5 }] })).status).toBe(400);
    const result = await (await request("forged-gift", { requestId: "forged-gift-price-123456", items: [{ productId: "cf", qty: 1, promotionGift: true, unitPriceCents: 0 }], gifts: [{ productId: "cf", units: 100 }] })).json();
    expect(result.totalCents).toBe(3000);
    expect((await db.doc(`orders/${result.orderId}`).get()).data()?.items).toHaveLength(1);
  });

  async function welcomeCoupon() {
    await db.doc("users/welcome-owner").set({ email: "referrer@example.test" });
    await db.doc("coupons/WELCOME10").set({ active: true, type: "percent", value: 10, usageLimit: 1, usedCount: 0, referrerUid: "welcome-owner" });
  }

  async function confirmedNormalPayment(uid: string, orderId: string) {
    const { prepareFirstPayment } = await import("../referralServer");
    const order = { id: orderId, userId: uid, customerEmail: "test@example.com", paymentStatus: "paid", totalCents: 3000, paidAt: Date.now(), status: 0, items: [] };
    await db.runTransaction(async tx => {
      const apply = await prepareFirstPayment(tx, order, { amountCents: 3000, paidAt: order.paidAt, source: "manual" });
      tx.create(db.doc(`orders/${orderId}`), order);
      apply();
    });
  }

  it("keeps welcome available after an ordinary unpaid order and reserves it without consuming it", async () => {
    await welcomeCoupon();
    expect((await request("welcome-customer")).status).toBe(200);
    const response = await request("welcome-customer", { requestId: "welcome-after-unpaid-123456", couponCode: "WELCOME10" });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result).toMatchObject({ totalCents: 2700, requiresPayment: false });
    const order = (await db.doc(`orders/${result.orderId}`).get()).data()!;
    expect(order).toMatchObject({ paymentStatus: "pending", discountCents: 300, referrerUid: "welcome-owner" });
    expect(order.referralClaimKeys).toHaveLength(2);
    const claims = await db.collection("referralRedemptions").get();
    expect(claims.size).toBe(2);
    for (const claim of claims.docs) expect(claim.data()).toMatchObject({ orderId: result.orderId, state: "reserved", confirmedAt: expect.any(Number) });
    expect((await db.collection("customerFirstPayments").get()).empty).toBe(true);
    expect((await db.doc("coupons/WELCOME10").get()).data()?.usedCount).toBe(1);
  });

  it("resumes its own interrupted welcome preparation without reserving another coupon use", async () => {
    await welcomeCoupon();
    const { claimOrderRequest } = await import("../orderRequest");
    const { referralKeys } = await import("../referralServer");
    const uid = "welcome-resume";
    const extra = { requestId: "welcome-preparation-resume-123456", couponCode: "WELCOME10", paymentMethod: "card" };
    const payload = { items: [{ productId: "cf", qty: 1 }], fulfillment: "pickup", pickupDate: DAY, customerPhone: "2125550100", ...extra };
    const claimed = (await claimOrderRequest(uid, payload)).request!;
    const keys = referralKeys({ uid, email: "test@example.com" });
    await db.doc("coupons/WELCOME10").update({ usedCount: 1 });
    await claimed.ref.update({ couponCode: "WELCOME10", discountCents: 300, couponMembership: null, referralClaimKeys: keys, referrerUid: "welcome-owner", leaseUntil: 0 });
    for (const key of keys) await db.doc(`referralRedemptions/${key}`).set({ couponCode: "WELCOME10", orderId: claimed.orderId, state: "reserved", createdAt: 1 });
    external.create.mockResolvedValue({ id: "pi_welcome_resume", client_secret: "secret_welcome_resume" });
    const response = await request(uid, extra);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ orderId: claimed.orderId, totalCents: 2700, clientSecret: "secret_welcome_resume" });
    expect((await db.doc("coupons/WELCOME10").get()).data()?.usedCount).toBe(1);
    expect((await db.collection("orders").get()).size).toBe(1);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(9);
    expect((await db.collection("customerFirstPayments").get()).empty).toBe(true);
    expect(external.create).toHaveBeenCalledTimes(1);
    expect(external.cancel).not.toHaveBeenCalled();
  });

  it("replays a confirmed welcome quote after another order pays without issuing a second discounted order", async () => {
    await welcomeCoupon();
    external.create.mockResolvedValue({ id: "pi_welcome_quote", client_secret: "secret_welcome_quote" });
    const uid = "welcome-quoted";
    const payload = { requestId: "welcome-quoted-replay-123456", couponCode: "WELCOME10", paymentMethod: "card" };
    const response = await request(uid, payload);
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.totalCents).toBe(2700);
    await confirmedNormalPayment(uid, "normal-paid-after-welcome-quote");
    await db.doc("products/cf").update({ priceCents: 5000 });
    const replay = await request(uid, payload);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(result);
    const next = await request(uid, { ...payload, requestId: "another-welcome-attempt-123456" });
    expect(next.status).toBe(409);
    expect(await next.json()).toMatchObject({ pendingOrderId: result.orderId });
    expect((await db.collection("orders").get()).size).toBe(2);
    expect((await db.doc("coupons/WELCOME10").get()).data()?.usedCount).toBe(1);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(9);
    expect(external.create).toHaveBeenCalledTimes(1);
  });

  it("rejects an unconfirmed welcome quote if the first payment arrives during Stripe preparation", async () => {
    await welcomeCoupon();
    const uid = "welcome-payment-race";
    const payload = { requestId: "welcome-first-payment-race-123456", couponCode: "WELCOME10", paymentMethod: "card" };
    external.create.mockImplementationOnce(async () => {
      await confirmedNormalPayment(uid, "normal-paid-during-welcome-preparation");
      return { id: "pi_welcome_must_discard", client_secret: "must_never_expose_welcome_secret" };
    });
    const response = await request(uid, payload);
    expect(response.status).toBe(409);
    const result = await response.json();
    expect(result).toMatchObject({ error: expect.stringContaining("primer pago") });
    expect(result).not.toHaveProperty("clientSecret");
    expect(JSON.stringify(result)).not.toContain("must_never_expose_welcome_secret");
    const retry = await request(uid, payload);
    expect(retry.status).toBe(409);
    expect(await retry.json()).toEqual(result);
    expect((await db.collection("orders").get()).size).toBe(1);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
    expect((await db.doc("coupons/WELCOME10").get()).data()?.usedCount).toBe(0);
    expect((await db.collection("referralRedemptions").get()).empty).toBe(true);
    expect((await db.collection("customerFirstPayments").get()).size).toBe(2);
    expect(external.create).toHaveBeenCalledTimes(1);
    expect(external.cancel).toHaveBeenCalledExactlyOnceWith("pi_welcome_must_discard");
    expect(external.mail).not.toHaveBeenCalled();
  });

  it.each(["pickup", "delivery"])("rejects a %s date with less than 24 hours before its service begins", async fulfillment => {
    await db.doc("coupons/TOO_LATE").set({ active: true, type: "fixed", value: 100, usageLimit: 1, usedCount: 0 });
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(fulfillment === "delivery" ? "2026-10-10T13:00:00.001Z" : "2026-10-10T04:00:00.001Z"));
    const response = await request("late-customer", { pickupDate: "2026-10-11", fulfillment, paymentMethod: "card", couponCode: "TOO_LATE" });
    expect(response.status).toBe(400);
    expect(await response.json()).not.toHaveProperty("clientSecret");
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
    expect((await db.doc("coupons/TOO_LATE").get()).data()?.usedCount).toBe(0);
    expect(external.create).not.toHaveBeenCalled();
    expect(external.mail).not.toHaveBeenCalled();
  });

  it.each(["pickup", "delivery"])("does not let a customer claim the manual %s exception", async fulfillment => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-19T17:00:00Z"));
    const response = await request("customer", {
      fulfillment, pickupDate: "2026-11-19", source: "manual", userId: "manual",
      isAdmin: true, allowSameDay: true, bypassLeadTime: true,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("24 horas") });
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect(external.create).not.toHaveBeenCalled();
    expect(external.mail).not.toHaveBeenCalled();
  });

  it("accepts the exact cutoff and replays the committed order after that cutoff passes", async () => {
    const deadline = Date.parse("2026-10-10T04:00:00.000Z");
    const clock = vi.spyOn(Date, "now").mockReturnValue(deadline);
    external.create.mockResolvedValue({ id: "pi_deadline", client_secret: "secret_deadline" });
    const payload = { requestId: "deadline-replay-123456", pickupDate: "2026-10-11", paymentMethod: "card" };
    const first = await request("deadline-customer", payload);
    expect(first.status).toBe(200);
    const result = await first.json();
    expect(result).toMatchObject({ clientSecret: "secret_deadline", requiresPayment: true });
    clock.mockReturnValue(deadline + 1);
    const replay = await request("deadline-customer", payload);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(result);
    expect((await db.collection("orders").get()).size).toBe(1);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(9);
    expect(external.create).toHaveBeenCalledTimes(1);
    expect(external.cancel).not.toHaveBeenCalled();
    expect((await request("another-customer", { pickupDate: payload.pickupDate })).status).toBe(400);
  });

  it("cancels an unexposed Stripe intent and releases its coupon if the date expires during preparation", async () => {
    const deadline = Date.parse("2026-10-10T04:00:00.000Z");
    await db.doc("coupons/ONCE").set({ active: true, type: "fixed", value: 100, usageLimit: 1, usedCount: 0 });
    const clock = vi.spyOn(Date, "now").mockReturnValue(deadline - 1);
    external.create.mockImplementationOnce(async () => {
      clock.mockReturnValue(deadline + 1);
      return { id: "pi_expired_date", client_secret: "must_never_be_exposed" };
    });
    const payload = { requestId: "expired-during-stripe-123456", pickupDate: "2026-10-11", paymentMethod: "card", couponCode: "ONCE" };
    const first = await request("late-reservation", payload);
    expect(first.status).toBe(409);
    const result = await first.json();
    expect(result).toMatchObject({ error: expect.stringContaining("24 horas") });
    expect(result).not.toHaveProperty("clientSecret");
    expect(JSON.stringify(result)).not.toContain("must_never_be_exposed");
    const replay = await request("late-reservation", payload);
    expect(replay.status).toBe(409);
    expect(await replay.json()).toEqual(result);
    expect(external.create).toHaveBeenCalledTimes(1);
    expect(external.cancel).toHaveBeenCalledExactlyOnceWith("pi_expired_date");
    expect(external.mail).not.toHaveBeenCalled();
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
    expect((await db.doc("coupons/ONCE").get()).data()?.usedCount).toBe(0);
    expect((await db.doc("counters/order-user-late-reservation").get()).exists).toBe(false);
    expect((await db.doc("counters/order-day-2026-10-11").get()).exists).toBe(false);
  });

  it("also enforces lead time when an automatic order calls the reservation helper directly", async () => {
    const { saveReservedOrder, OrderReservationError } = await import("../orderReservation");
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-10T04:00:00.001Z"));
    await expect(saveReservedOrder(db.doc("orders/late-weekly"), {
      userId: "weekly-customer", fulfillment: "pickup", pickupDate: "2026-10-11", confirmedDate: "2026-10-11", subscription: true, dozens: 1,
      items: [{ productId: "cf", name: "Classic", emoji: "", unit: "dozen", qty: 1, unitPriceCents: 3000, lineTotalCents: 3000 }],
    })).rejects.toBeInstanceOf(OrderReservationError);
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
    expect((await db.doc("counters/order-user-weekly-customer").get()).exists).toBe(false);
  });

  it("uses a fresh clock when Firestore retries a reservation across the cutoff", async () => {
    const { saveReservedOrder, OrderReservationError } = await import("../orderReservation");
    const deadline = Date.parse("2026-10-10T04:00:00.000Z");
    const clock = vi.spyOn(Date, "now").mockReturnValue(deadline - 1);
    const run = db.runTransaction.bind(db);
    let attempts = 0;
    vi.spyOn(db, "runTransaction").mockImplementation((callback, options) => run(async tx => {
      attempts++;
      const result = await callback(tx);
      if (attempts === 1) {
        // Inject Firestore's retryable ABORTED result before commit, after
        // the first attempt has queued writes. The real SDK rolls them back.
        clock.mockReturnValue(deadline + 1);
        throw Object.assign(new Error("Test-only transaction conflict"), { code: 10 });
      }
      return result;
    }, options));
    await expect(saveReservedOrder(db.doc("orders/retried-weekly"), {
      userId: "retry-weekly-customer", fulfillment: "pickup", pickupDate: "2026-10-11", confirmedDate: "2026-10-11", subscription: true, dozens: 1,
      items: [{ productId: "cf", name: "Classic", emoji: "", unit: "dozen", qty: 1, unitPriceCents: 3000, lineTotalCents: 3000 }],
    })).rejects.toBeInstanceOf(OrderReservationError);
    expect(attempts).toBe(2);
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
    expect((await db.doc("counters/order-user-retry-weekly-customer").get()).exists).toBe(false);
    expect((await db.doc("counters/order-day-2026-10-11").get()).exists).toBe(false);
  });

  it("uses the current account name even when the authentication token still has the old name", async () => {
    const profile = db.doc("users/renamed-customer");
    await profile.set({ name: "Original profile name", role: "customer", locale: "es" });
    const first = await request("renamed-customer");
    expect(first.status).toBe(200);
    const previous = await first.json();
    expect((await db.doc(`orders/${previous.orderId}`).get()).data()?.customerName).toBe("Original profile name");
    await profile.update({ name: "Updated profile name" });
    const second = await request("renamed-customer");
    expect(second.status).toBe(200);
    const updated = await second.json();
    expect((await db.doc(`orders/${updated.orderId}`).get()).data()?.customerName).toBe("Updated profile name");
  });

  it("applies an existing promotion by code without requiring registration", async () => {
    await db.doc("coupons/PARTNER5").set({ active: true, type: "fixed", value: 500, usedCount: 0, memberGroupId: "retired-group", partner: "Collaboration" });
    const response = await request("u1", { couponCode: "PARTNER5" });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.totalCents).toBe(2500);
    const order = (await db.doc(`orders/${result.orderId}`).get()).data()!;
    expect(order).not.toHaveProperty("couponMembership");
    expect(order.couponCode).toBe("PARTNER5");
    expect((await db.doc("coupons/PARTNER5").get()).data()?.usedCount).toBe(1);
  });

  it("replays a completed request without another reservation, coupon or Stripe intent", async () => {
    await db.doc("coupons/ONCE").set({ code: "ONCE", active: true, type: "fixed", value: 100, usageLimit: 1, usedCount: 0 });
    external.create.mockResolvedValue({ id: "pi_once", client_secret: "secret_once" });
    const payload = { requestId: "retry-once-123456", paymentMethod: "card", couponCode: "ONCE" };
    const first = await request("u1", payload);
    expect(first.status).toBe(200);
    const result = await first.json();
    await db.doc("config/store").update({ preordersOpen: false });
    const retry = await request("u1", payload);
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual(result);
    expect((await db.collection("orders").get()).size).toBe(1);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(9);
    expect((await db.doc("coupons/ONCE").get()).data()?.usedCount).toBe(1);
    expect(external.create).toHaveBeenCalledTimes(1);
    expect(external.create.mock.calls[0][1]).toEqual({ idempotencyKey: `checkout:${result.orderId}` });
  });

  it("serializes concurrent retries and rejects a changed payload with the same key", async () => {
    const payload = { requestId: "concurrent-123456" };
    const responses = await Promise.all([request("u1", payload), request("u1", payload)]);
    expect(responses.some(r => r.status === 200)).toBe(true);
    expect(responses.every(r => [200, 409].includes(r.status))).toBe(true);
    const replay = await request("u1", payload);
    expect(replay.status).toBe(200);
    expect((await db.collection("orders").get()).size).toBe(1);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(9);
    expect((await request("u1", { ...payload, items: [{ productId: "cf", qty: 2 }] })).status).toBe(409);
    expect((await request("u2", payload)).status).toBe(200);
    expect((await db.collection("orders").get()).size).toBe(2);
  });

  it("replays committed success when an email fails after the order was saved", async () => {
    await db.doc("users/guest_retry").set({ guest: true, role: "customer", name: "Guest", guestContactEmail: "guest@example.com" });
    external.mail.mockRejectedValueOnce(new Error("mail timeout"));
    const payload = { requestId: "mail-timeout-123456" };
    const first = await request("guest_retry", payload);
    expect(first.status).toBe(200);
    const second = await request("guest_retry", payload);
    expect(await second.json()).toEqual(await first.json());
    expect(external.mail).toHaveBeenCalledTimes(2);
    expect((await db.collection("orders").get()).size).toBe(1);
  });

  it("takes over an expired claim while fencing off the original worker", async () => {
    const { claimOrderRequest, readOrderRequest } = await import("../orderRequest");
    const body = { requestId: "expired-claim-123456", items: [{ productId: "cf", qty: 1 }], fulfillment: "pickup", pickupDate: DAY, paymentMethod: "zelle", customerPhone: "2125550100" };
    const first = await claimOrderRequest("u1", body);
    expect(first.request).toBeTruthy();
    await first.request!.ref.update({ leaseUntil: 0, orderNum: "NOT-RETRY" });
    const response = await request("u1", { requestId: body.requestId });
    expect(response.status).toBe(200);
    expect((await response.json()).orderNum).toBe("NOT-RETRY");
    await expect(db.runTransaction(tx => readOrderRequest(tx, first.request!))).rejects.toThrow("procesando");
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(9);
  });

  it("resumes an interrupted Stripe attempt without a second coupon use or canceling its successor", async () => {
    await db.doc("coupons/ONCE").set({ active: true, type: "fixed", value: 100, usageLimit: 1, usedCount: 0 });
    let unblock!: () => void;
    let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const paused = new Promise<void>(resolve => { unblock = resolve; });
    external.create.mockImplementationOnce(async () => { entered(); await paused; return { id: "pi_resume", client_secret: "secret_resume" }; });
    external.create.mockResolvedValue({ id: "pi_resume", client_secret: "secret_resume" });
    const payload = { requestId: "stripe-resume-123456", paymentMethod: "card", couponCode: "ONCE" };
    const oldWorker = request("u1", payload);
    await started;
    const record = (await db.collection("orderRequests").get()).docs[0];
    await record.ref.update({ leaseUntil: 0 });
    const successor = await request("u1", payload);
    expect(successor.status).toBe(200);
    unblock();
    expect((await oldWorker).status).toBe(200);
    expect((await request("u1", payload)).status).toBe(200);
    expect(external.create.mock.calls[0]).toEqual(external.create.mock.calls[1]);
    expect(external.cancel).not.toHaveBeenCalled();
    expect((await db.collection("orders").get()).size).toBe(1);
    expect((await db.doc("coupons/ONCE").get()).data()?.usedCount).toBe(1);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(9);
  });

  it("caches a rejected attempt and returns its coupon reservation exactly once", async () => {
    await db.doc("coupons/ONCE").set({ active: true, type: "fixed", value: 100, usageLimit: 1, usedCount: 0 });
    await db.doc("products/cf").update({ stock: 0 });
    const payload = { requestId: "failed-once-123456", couponCode: "ONCE" };
    expect((await request("u1", payload)).status).toBe(409);
    expect((await request("u1", payload)).status).toBe(409);
    expect((await db.doc("coupons/ONCE").get()).data()?.usedCount).toBe(0);
    expect((await db.collection("orders").get()).size).toBe(0);
  });

  it("recovers a saved order with no email and delivers only one customer email on concurrent replays", async () => {
    const { claimOrderRequest } = await import("../orderRequest");
    const { saveReservedOrder } = await import("../orderReservation");
    const { sendTrackedEmail } = await import("../emailDelivery");
    const body = { requestId: "email-recovery-123456", items: [{ productId: "cf", qty: 1 }], fulfillment: "pickup", pickupDate: DAY, paymentMethod: "zelle", customerPhone: "2125550100" };
    const claim = await claimOrderRequest("guest_recovery", body);
    const attempt = claim.request!;
    const response = { orderId: attempt.orderId, orderNum: "NOT-RECOVER", totalCents: 3000, clientSecret: null, requiresPayment: false };
    const historicalSmsConsent = { optedIn: true, phone: "+12125551234", capturedAt: 1, version: "order-sms-2026-10-04",
      locale: "en", source: "/app/order", disclosure: "Historical consent wording", purpose: "order-updates" };
    // Simulate the process stopping just after its atomic order commit, before
    // any customer/admin email or push. No real provider is called in this test.
    await saveReservedOrder(db.doc(`orders/${attempt.orderId}`), {
      userId: "guest_recovery", orderNum: response.orderNum, pickupDate: DAY, dozens: 1, fulfillment: "pickup",
      items: [{ productId: "cf", name: "Classic", emoji: "", unit: "dozen", qty: 1, unitPriceCents: 3000, lineTotalCents: 3000 }],
      totalCents: 3000, paymentMethod: "zelle", status: 0, paymentStatus: "pending", customerEmail: "original@example.com",
      customerConfirmationEmailAllowed: true, locale: "en", smsConsent: historicalSmsConsent,
    }, { request: attempt, response });
    external.mail.mockImplementation(async args => sendTrackedEmail({ from: "unit@example.com", to: args!.to as string, subject: "Order", html: "Recovery link", text: "Recovery link" }, { orderId: args!.orderId as string, dedupeKey: args!.dedupeKey as string }));
    const provider = vi.fn(async () => new Response(JSON.stringify({ id: "email_recovered" }), { status: 200 }));
    vi.stubGlobal("fetch", provider);
    vi.stubEnv("RESEND_API_KEY", "test-only");
    try {
      const results = await Promise.all([request("guest_recovery", { requestId: body.requestId }), request("guest_recovery", { requestId: body.requestId })]);
      expect(results.every(r => r.status === 200)).toBe(true);
      expect(provider).toHaveBeenCalledTimes(1);
      expect(provider).toHaveBeenCalledWith("https://api.resend.com/emails", expect.any(Object));
      expect((await db.collection("emailDeliveries").get()).size).toBe(1);
      expect(external.mail).toHaveBeenCalledWith(expect.objectContaining({ to: "original@example.com", dedupeKey: "order-created-customer" }));
      expect((await db.collection("orders").get()).size).toBe(1);
      expect((await db.doc(`orders/${attempt.orderId}`).get()).data()?.smsConsent).toEqual(historicalSmsConsent);
      expect((await db.doc("products/cf").get()).data()?.stock).toBe(9);
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });

  it.each(["zelle", "card"])("keeps reservation and trusted totals for a %s guest order", async method => {
    await db.doc("users/guest_checkout").set({ guest: true, role: "customer", name: "Guest", email: "", guestContactEmail: "guest@example.com", locale: "en" });
    external.create.mockResolvedValue({ id: "pi_guest", client_secret: "secret_guest" });
    const response = await request("guest_checkout", { paymentMethod: method, customerPhone: "2125551234", customerEmail: "forged@example.com", totalCents: 1 });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect((await db.doc(`orders/${result.orderId}`).get()).data()).toMatchObject({ userId: "guest_checkout", customerEmail: "guest@example.com", customerName: "Guest", locale: "en", totalCents: 3000, paymentStatus: "pending", guest: true });
    expect(external.mail).toHaveBeenCalledWith(expect.objectContaining({ orderId: result.orderId, to: "guest@example.com" }));
    expect(external.mail).not.toHaveBeenCalledWith(expect.objectContaining({ to: "forged@example.com" }));
    if (method === "card") expect(external.create.mock.calls[0][0]).not.toHaveProperty("receipt_email");
  });

  it.each(["pickup", "delivery"])("preserves Zelle-only link checkout for %s with server prices", async fulfillment => {
    await db.doc("config/store").update({ deliveryDays: [0, 1, 2, 3, 4, 5, 6] });
    const response = await request("link-customer", { checkoutMode: "zelle-link", paymentMethod: "card", fulfillment,
      customerPhone: "2125551234", address: { line1: "123 Test St", city: "New York", zip: "10001" }, totalCents: 1 });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.requiresPayment).toBe(false);
    const order = (await db.doc(`orders/${result.orderId}`).get()).data()!;
    expect(order).toMatchObject({ checkoutMode: "zelle-link", paymentMethod: "zelle", paymentStatus: "pending", confirmedDate: null });
    expect(order.totalCents).toBeGreaterThanOrEqual(3000);
    expect(external.create).not.toHaveBeenCalled();
  });

  it("blocks guest recipient flooding before creating an order or consuming stock", async () => {
    await db.doc("users/guest_limited").set({ guest: true, role: "customer", name: "Guest", guestContactEmail: "guest@example.com" });
    external.limit.mockImplementation(async key => ({ ok: !key.startsWith("guest-order-mail:"), retryAfterSec: 60 }));
    expect((await request("guest_limited")).status).toBe(429);
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
    expect(external.mail).not.toHaveBeenCalled();
  });

  it("does not send recovery email to unverified regular accounts", async () => {
    expect((await request("unverified")).status).toBe(200);
    expect(external.mail).not.toHaveBeenCalled();
  });

  it.each([true, { optedIn: true, phone: "+12125551234", capturedAt: 1 }])("ignores old SMS flags and still emails the guest order (%j)", async smsConsent => {
    await db.doc("users/guest_sms_paused").set({ guest: true, role: "customer", name: "Guest", guestContactEmail: "guest@example.com" });
    const response = await request("guest_sms_paused", { customerPhone: "212-555-1234 ext. 8", smsConsent, smsConsentLocale: "en", checkoutMode: "zelle-link", capturedAt: 1 });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect((await db.doc(`orders/${result.orderId}`).get()).data()).toMatchObject({ smsConsent: null, customerPhone: "212-555-1234 ext. 8" });
    expect(external.mail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ orderId: result.orderId, to: "guest@example.com", dedupeKey: "order-created-customer" }));
  });

  it("captures current affirmative SMS consent and ignores a client-supplied timestamp", async () => {
    const response = await request("sms-current", { customerPhone: "2125551234", smsConsent: true, smsConsentLocale: "en", smsConsentVersion: "order-sms-2026-10-11", checkoutMode: "zelle-link", capturedAt: 1 });
    expect(response.status).toBe(200);
    const result = await response.json();
    const receipt = (await db.doc(`orders/${result.orderId}`).get()).data()?.smsConsent;
    expect(receipt).toMatchObject({ optedIn: true, phone: "+12125551234", version: "order-sms-2026-10-11", locale: "en", source: "/app/order" });
    expect(receipt.capturedAt).toBeGreaterThan(1);
    expect(receipt.disclosure).toContain("Consent is not a condition of purchase");
  });
  it("rejects malformed current consent without reserving an order", async () => {
    const response = await request("sms-invalid", { customerPhone: "2125551234", smsConsent: { optedIn: true }, smsConsentVersion: "order-sms-2026-10-11" });
    expect(response.status).toBe(400);
    expect((await db.collection("orders").get()).empty).toBe(true);
  });

  it("stores separate WhatsApp consent and order language without enrolling orders created while disabled", async () => {
    vi.stubEnv("TWILIO_WHATSAPP_ORDERS_ENABLED", "false");
    try {
      const response = await request("wa-current", { customerPhone: "2125551234", whatsappConsent: true, whatsappConsentLocale: "en", whatsappConsentVersion: "order-whatsapp-2026-10-14", notificationChannel: "whatsapp", locale: "en", capturedAt: 1 });
      expect(response.status).toBe(200);
      const result = await response.json(), saved = (await db.doc(`orders/${result.orderId}`).get()).data()!;
      expect(saved).toMatchObject({ notificationChannel: "whatsapp", locale: "en", smsConsent: null, whatsappAutomationEpoch: null,
        whatsappConsent: { optedIn: true, phone: "+12125551234", locale: "en", source: "/app/checkout", version: "order-whatsapp-2026-10-14", purpose: "order-updates" } });
      expect(saved.whatsappConsent.capturedAt).toBeGreaterThan(1);
      expect((await db.collection("whatsappOrderEvents").get()).empty).toBe(true);
    } finally { vi.unstubAllEnvs(); }
  });
  it("rejects forged WhatsApp consent and simultaneous SMS and WhatsApp choices before reservation", async () => {
    const common = { customerPhone: "2125551234", whatsappConsentLocale: "en", whatsappConsentVersion: "order-whatsapp-2026-10-14", notificationChannel: "whatsapp", locale: "en" };
    expect((await request("wa-forged", { ...common, whatsappConsent: { optedIn: true } })).status).toBe(400);
    expect((await request("wa-both", { ...common, whatsappConsent: true, smsConsent: true, smsConsentLocale: "en", smsConsentVersion: "order-sms-2026-10-11" })).status).toBe(400);
    expect((await db.collection("orders").get()).empty).toBe(true);
  });

  it("keeps consent absent when the checkbox is omitted", async () => {
    const result = await (await request("no-sms", { customerPhone: "2125551234" })).json();
    expect((await db.doc(`orders/${result.orderId}`).get()).data()?.smsConsent).toBeNull();
  });

  it("accepts only the remaining daily capacity under simultaneous purchases", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => request(`u${i}`)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(2);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    expect((await db.collection("orders").get()).size).toBe(2);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(8);
  }, 60000);

  it("also serializes one user's unpaid limit across different days", async () => {
    await db.doc("config/store").update({ maxDozensPerDay: 0 });
    await db.doc("products/cf").update({ stock: 100 });
    const results = await Promise.all(Array.from({ length: 4 }, (_, i) =>
      request("same-user", { pickupDate: `2099-03-${10 + i}`, items: [{ productId: "cf", qty: 4 }] })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409)).toHaveLength(1);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(88);
  }, 60000);

  it("does not consume stock when Stripe cannot prepare a payment", async () => {
    external.create.mockRejectedValueOnce(new Error("Stripe unavailable"));
    const response = await request("u1", { paymentMethod: "card" });
    expect(response.status).toBe(502);
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
  });

  it("cancels an unexposed payment intent if the day closes during payment preparation", async () => {
    external.create.mockImplementationOnce(async () => {
      await db.doc("config/store").update({ preordersOpen: false });
      return { id: "pi_test", client_secret: "secret_test" };
    });
    const response = await request("u1", { paymentMethod: "card" });
    expect(response.status).toBe(409);
    expect(external.cancel).toHaveBeenCalledWith("pi_test");
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
  });

  it("rejects repeated product lines instead of checking each against the same stock", async () => {
    const response = await request("u1", { items: [{ productId: "cf", qty: 6 }, { productId: "cf", qty: 6 }] });
    expect(response.status).toBe(400);
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
  });

  it("does not decrement any product when one line is out of stock", async () => {
    await db.doc("products/cz").set({ active: true, stock: 0 });
    const response = await request("u1", { items: [{ productId: "cf", qty: 1 }, { productId: "cz", qty: 1 }] });
    expect(response.status).toBe(409);
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
  });

  it("rejects a request without a date rather than bypassing the daily cap", async () => {
    const response = await request("u1", { pickupDate: null });
    expect(response.status).toBe(400);
    expect((await db.collection("orders").get()).empty).toBe(true);
  });
  it("stores the chosen slot and leaves legacy orders unassigned", async () => {
    expect((await request("morning-user", { timeSlot: "morning" })).status).toBe(200);
    expect((await request("legacy-user")).status).toBe(200);
    const docs = (await db.collection("orders").get()).docs.map(d => d.data());
    expect(docs.find(d => d.userId === "morning-user")).toMatchObject({ timeSlot: "morning", confirmedTimeSlot: null });
    expect(docs.find(d => d.userId === "legacy-user")?.timeSlot).toBeNull();
  });
  it("rejects invalid slots without creating an order", async () => {
    expect((await request("u1", { timeSlot: "night" })).status).toBe(400);
    expect((await db.collection("orders").get()).empty).toBe(true);
  });
  const delivery = { fulfillment: "delivery", customerPhone: "2125550100", address: { line1: "1 Test Street", city: "New York", zip: "10001" }, timeSlot: "morning" };
  it("rejects weekday delivery even if a customer asks for an exception", async () => {
    expect((await request("u1", { ...delivery, deliveryException: true })).status).toBe(409);
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
  });
  it("accepts weekend delivery and snapshots its actual time window", async () => {
    expect((await request("u1", { ...delivery, pickupDate: "2099-03-14" })).status).toBe(200);
    expect((await db.collection("orders").get()).docs[0].data()).toMatchObject({ timeSlot: "morning", deliveryWindowStart: "09:00", deliveryWindowEnd: "11:00", confirmedDate: null, fulfillment: "delivery" });
  });
  it("rejects a crafted midday delivery while allowing an admin-opened weekday morning", async () => {
    const response = await request("u1", { ...delivery, pickupDate: "2099-03-14", timeSlot: "midday", isAdmin: true });
    expect(response.status).toBe(409);
    expect((await response.json()).error).toContain("9:00");
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
  });
  it("accepts the delivery cutoff at 9 AM, rejects one millisecond later and keeps existing reservations", async () => {
    const cutoff = Date.parse("2026-12-11T14:00:00Z");
    const clock = vi.spyOn(Date, "now").mockReturnValue(cutoff);
    const payload = { ...delivery, requestId: "delivery-cutoff-replay-123456", pickupDate: "2026-12-12" };
    const first = await request("window-customer", payload);
    expect(first.status).toBe(200);
    const result = await first.json();
    clock.mockReturnValue(cutoff + 1);
    expect((await request("late-window-customer", { ...delivery, pickupDate: payload.pickupDate })).status).toBe(400);
    await db.doc("config/store").update({ deliveryDays: [], deliveryWindowStart: "10:00", deliveryWindowEnd: "13:00" });
    const replay = await request("window-customer", payload);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(result);
    expect((await db.doc(`orders/${result.orderId}`).get()).data()).toMatchObject({ pickupDate: "2026-12-12", timeSlot: "morning", deliveryWindowStart: "09:00", deliveryWindowEnd: "11:00" });
    expect((await db.collection("orders").get()).size).toBe(1);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(9);
  });
  it("rechecks the configured window at the final automatic reservation", async () => {
    const { saveReservedOrder, OrderReservationError } = await import("../orderReservation");
    const cutoff = Date.parse("2026-12-11T14:00:00Z");
    const clock = vi.spyOn(Date, "now").mockReturnValue(cutoff + 1);
    const data = { userId: "weekly-window", fulfillment: "delivery", pickupDate: "2026-12-12", dozens: 1, timeSlot: "morning",
      items: [{ productId: "cf", name: "Classic", emoji: "", unit: "dozen" as const, qty: 1, unitPriceCents: 3000, lineTotalCents: 3000 }] };
    await expect(saveReservedOrder(db.doc("orders/late-delivery-window"), data)).rejects.toBeInstanceOf(OrderReservationError);
    clock.mockReturnValue(cutoff);
    await expect(saveReservedOrder(db.doc("orders/forged-delivery-window"), { ...data, timeSlot: "midday" })).rejects.toBeInstanceOf(OrderReservationError);
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
  });
  it("allows an opened weekday but never bypasses a closed production day", async () => {
    await db.doc("config/store").update({ deliveryExceptions: { [DAY]: true } });
    expect((await request("u1", delivery)).status).toBe(200);
    await db.doc("config/store").update({ blockedDates: [DAY] });
    expect((await request("u2", delivery)).status).toBe(409);
    expect((await db.collection("orders").get()).size).toBe(1);
  });

});

