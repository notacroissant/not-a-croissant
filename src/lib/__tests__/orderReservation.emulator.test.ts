import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
  verifyBearer: async (header: string | null) => header?.startsWith("Bearer ")
    ? { uid: header.slice(7), email: "test@example.com", email_verified: false, guest: header.slice(7).startsWith("guest_") } : null,
}));
const external = vi.hoisted(() => ({
  mail: vi.fn(async () => true), limit: vi.fn(async (_key: string) => ({ ok: true, retryAfterSec: 60 })),
  create: vi.fn(), cancel: vi.fn(async () => ({})),
}));
vi.mock("@/lib/direccionServer", () => ({ comprobarDireccion: async () => null, textoDeDireccion: () => "test-address" }));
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
    items: [{ productId: "cf", qty: 1 }], fulfillment: "pickup", pickupDate: DAY, paymentMethod: "zelle", ...extra,
  }),
}));

beforeAll(async () => {
  if (!emulator) return;
  db = (await import("../firebase/admin")).adminDb();
  ({ POST } = await import("@/app/api/orders/route"));
});
beforeEach(async () => {
  if (!emulator) return;
  for (const collection of ["orders", "counters", "products", "coupons", "orderNums"]) {
    const docs = await db.collection(collection).get();
    await Promise.all(docs.docs.map((d) => d.ref.delete()));
  }
  await db.doc("config/store").set({ preordersOpen: true, maxDozensPerDay: 2, blockedDates: [] });
  await db.doc("products/cf").set({ active: true, stock: 10, priceCents: 3000 });
  external.mail.mockClear();
  external.limit.mockReset().mockResolvedValue({ ok: true, retryAfterSec: 60 });
  external.create.mockReset();
  external.cancel.mockClear();
});

describe.skipIf(!emulator)("order reservation through the public order API", () => {
  it.each(["zelle", "card"])("keeps reservation and trusted totals for a %s guest order", async method => {
    await db.doc("users/guest_checkout").set({ guest: true, role: "customer", name: "Guest", email: "", guestContactEmail: "guest@example.com", locale: "en" });
    external.create.mockResolvedValue({ id: "pi_guest", client_secret: "secret_guest" });
    const response = await request("guest_checkout", { paymentMethod: method, customerPhone: "2125551234", customerEmail: "forged@example.com", totalCents: 1 });
    expect(response.status).toBe(200);
    const result = await response.json();
    expect((await db.doc(`orders/${result.orderId}`).get()).data()).toMatchObject({ userId: "guest_checkout", customerEmail: "guest@example.com", customerName: "Guest", locale: "en", totalCents: 3000, paymentStatus: "pending", guest: true });
    expect(external.mail).toHaveBeenCalledWith(expect.objectContaining({ orderId: result.orderId, to: "guest@example.com" }));
    expect(external.mail).not.toHaveBeenCalledWith(expect.objectContaining({ to: "forged@example.com" }));
    if (method === "card") expect(external.create.mock.calls[0][0].receipt_email).toBe("guest@example.com");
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

  it("persists explicit SMS consent without trusting client evidence", async () => {
    const response = await request("sms-customer", { customerPhone: "2125551234", smsConsent: true, smsConsentLocale: "en", checkoutMode: "zelle-link", capturedAt: 1 });
    expect(response.status).toBe(200);
    const result = await response.json();
    const consent = (await db.doc(`orders/${result.orderId}`).get()).data()?.smsConsent;
    expect(consent).toMatchObject({ optedIn: true, phone: "+12125551234", locale: "en", source: "/app/order", purpose: "order-updates" });
    expect(consent.capturedAt).toBeGreaterThan(1);
    expect(consent.disclosure).toContain("STOP");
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
  const delivery = { fulfillment: "delivery", customerPhone: "2125550100", address: { line1: "1 Test Street", city: "New York", zip: "10001" }, timeSlot: "midday" };
  it("rejects weekday delivery even if a customer asks for an exception", async () => {
    expect((await request("u1", { ...delivery, deliveryException: true })).status).toBe(409);
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(10);
  });
  it("accepts weekend delivery and stores its time slot", async () => {
    expect((await request("u1", { ...delivery, pickupDate: "2099-03-14" })).status).toBe(200);
    expect((await db.collection("orders").get()).docs[0].data()).toMatchObject({ timeSlot: "midday", confirmedDate: null, fulfillment: "delivery" });
  });
  it("allows an opened weekday but never bypasses a closed production day", async () => {
    await db.doc("config/store").update({ deliveryExceptions: { [DAY]: true } });
    expect((await request("u1", delivery)).status).toBe(200);
    await db.doc("config/store").update({ blockedDates: [DAY] });
    expect((await request("u2", delivery)).status).toBe(409);
    expect((await db.collection("orders").get()).size).toBe(1);
  });

});
