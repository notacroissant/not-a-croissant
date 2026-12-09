import { createHash } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";

vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const external = vi.hoisted(() => ({ create: vi.fn(), cancel: vi.fn(), mail: vi.fn(), recovery: vi.fn(), push: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => emulatorDb("sms-replay"),
  adminAuth: () => ({ getUser: async () => ({ email: "customer@example.test", emailVerified: true }) }),
  verifyBearer: async (header: string | null) => header?.startsWith("Bearer ")
    ? { uid: header.slice(7), email: "customer@example.test", email_verified: true } : null,
}));
vi.mock("@/lib/botProtection", () => ({ checkShopper: async () => null }));
vi.mock("@/lib/stripe", () => ({ stripe: { paymentIntents: { create: external.create, cancel: external.cancel } } }));
vi.mock("@/lib/email", () => ({ sendEmail: external.mail, newOrderAdminEmail: () => ({ subject: "Test", body: "Test" }) }));
vi.mock("@/lib/orderRecoveryEmail", () => ({ ensureOrderRecoveryEmail: external.recovery }));
vi.mock("@/lib/correosServer", () => ({ destinatariosDeAvisos: async () => [] }));
vi.mock("@/lib/push", () => ({ sendAdminPush: external.push }));
vi.mock("@/lib/gcal", () => ({ sincronizarEntregaEnSegundoPlano: vi.fn() }));
vi.mock("@/lib/notifyError", () => ({ notifyError: vi.fn() }));
vi.mock("@/lib/direccionServer", () => ({ comprobarDireccion: async () => ({ precision: "exacta", state: "NY", county: "New York County", line1: "", city: "", zip: "", lat: 40.79, lng: -73.94 }), textoDeDireccion: () => "test" }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "test", rateLimit: async () => ({ ok: true }), tooManyRequests: () => new Response(null, { status: 429 }) }));

const UID = "sms-replay-customer";
const REQUEST_ID = "previous-checkout-request-123456789";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
// This is the original persisted hash algorithm, deliberately independent of
// claimOrderRequest. The seeded records include both former consent fields.
function originalCanonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(originalCanonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${originalCanonical(v)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}
function currentBody(): Record<string, unknown> {
  return {
    items: [{ productId: "cf", qty: 1 }], fulfillment: "pickup", timeSlot: null,
    // An existing committed response survives the cutoff. A new reservation
    // with this same old date must still fail the ordinary date validation.
    pickupDate: "2020-01-01", address: null, customerPhone: "2125551234",
    paymentMethod: "card", notes: "Original note", couponCode: null,
  };
}
let db: FirebaseFirestore.Firestore;
let POST: typeof import("@/app/api/orders/route").POST;
let requests: typeof import("../orderRequest");
const post = (over: Record<string, unknown> = {}, uid = UID) => POST(new Request("http://test/api/orders", {
  method: "POST", headers: { Authorization: `Bearer ${uid}`, "Content-Type": "application/json" },
  body: JSON.stringify({ ...currentBody(), requestId: REQUEST_ID, ...over }),
}));
async function seedLegacy(consent: unknown, locale: string, extra: Record<string, unknown> = {}) {
  const key = hash(`${UID}:${REQUEST_ID}`), orderId = `checkout_${key}`;
  const ref = db.doc(`orderRequests/${key}`);
  await ref.set({
    fingerprint: hash(originalCanonical({ ...currentBody(), smsConsent: consent, smsConsentLocale: locale })),
    userId: UID, orderId, owner: "original-worker", leaseUntil: 0,
    orderNum: "NAC-ORIGINAL", couponCode: null, ...extra,
  });
  return { ref, orderId };
}
async function committed(consent: boolean, locale: string) {
  const key = hash(`${UID}:${REQUEST_ID}`), orderId = `checkout_${key}`;
  const response = { orderId, orderNum: "NAC-ORIGINAL", totalCents: 3000, clientSecret: "fake-test-payment-secret", requiresPayment: true };
  const seeded = await seedLegacy(consent, locale, { response, status: 200 });
  await db.doc(`orders/${orderId}`).set({ userId: UID, orderNum: response.orderNum, paymentStatus: "pending", totalCents: 3000, stripePaymentIntentId: "pi_fake_original" });
  return { ...seeded, response };
}

beforeAll(async () => {
  if (!enabled) return;
  db = emulatorDb("sms-replay");
  requests = await import("../orderRequest");
  ({ POST } = await import("@/app/api/orders/route"));
});
beforeEach(async () => {
  if (!enabled) return;
  vi.clearAllMocks();
  external.mail.mockResolvedValue(true); external.recovery.mockResolvedValue(undefined);
  external.create.mockRejectedValue(new Error("A replay must never create another test payment"));
  await Promise.all(["orders", "orderRequests", "products", "counters", "coupons", "referralRedemptions", "customerFirstPayments"].map(name => db.recursiveDelete(db.collection(name))));
  await db.doc("products/cf").set({ stock: 9, active: true, priceCents: 3000 });
  await db.doc("config/store").set({ preordersOpen: false, blockedDates: ["2020-01-01"] });
});

describe.skipIf(!enabled)("retired SMS fields preserve order idempotency", () => {
  it.each([[false, "es"], [false, "en"], [true, "es"], [true, "en"]] as const)("replays the real legacy success hash for %s/%s without another reservation/payment", async (consent, locale) => {
    const saved = await committed(consent, locale);
    const before = (await saved.ref.get()).data();
    const replies = await Promise.all([post(), post()]);
    for (const reply of replies) {
      expect(reply.status).toBe(200);
      expect(await reply.json()).toEqual(saved.response);
    }
    expect((await saved.ref.get()).data()).toEqual(before);
    expect((await db.collection("orders").get()).size).toBe(1);
    expect((await db.doc("products/cf").get()).data()?.stock).toBe(9);
    expect(external.create).not.toHaveBeenCalled(); expect(external.cancel).not.toHaveBeenCalled();
    expect(external.mail).not.toHaveBeenCalled(); expect(external.push).not.toHaveBeenCalled();
    expect(external.recovery).toHaveBeenCalledWith(saved.orderId, UID);
  });

  it("keeps an active legacy lease busy without stealing the worker's reservation", async () => {
    const saved = await seedLegacy(true, "en", { leaseUntil: Date.now() + 60_000, couponCode: "WELCOME", discountCents: 300 });
    const before = (await saved.ref.get()).data();
    const response = await post();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ retryable: true });
    expect((await saved.ref.get()).data()).toEqual(before);
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect(external.create).not.toHaveBeenCalled(); expect(external.recovery).not.toHaveBeenCalled();
  });

  it("resumes an expired legacy lease once, preserving order number/coupon and storing a modern fingerprint", async () => {
    const saved = await seedLegacy(false, "es", { leaseUntil: 1, couponCode: "WELCOME", discountCents: 300, referralClaimKeys: ["a".repeat(64)] });
    const body = { ...currentBody(), requestId: REQUEST_ID };
    const attempts = await Promise.all([requests.claimOrderRequest(UID, body), requests.claimOrderRequest(UID, body)]);
    const resumed = attempts.find(attempt => attempt.request)?.request;
    expect(resumed?.orderId).toBe(saved.orderId);
    expect(attempts.filter(attempt => attempt.busy)).toHaveLength(1);
    expect((await saved.ref.get()).data()).toMatchObject({
      fingerprint: hash(originalCanonical(currentBody())), userId: UID, orderId: saved.orderId,
      owner: resumed!.owner, orderNum: "NAC-ORIGINAL", couponCode: "WELCOME", discountCents: 300, referralClaimKeys: ["a".repeat(64)],
    });
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect(external.create).not.toHaveBeenCalled();
  });

  it("does not turn an expired, uncommitted legacy attempt into a new reservation past the cutoff", async () => {
    const saved = await seedLegacy(true, "es", { leaseUntil: 1 });
    const response = await post();
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("24 horas") });
    expect((await saved.ref.get()).data()).toMatchObject({ status: 400, leaseUntil: 0, fingerprint: hash(originalCanonical(currentBody())) });
    expect((await db.collection("orders").get()).empty).toBe(true);
    expect(external.create).not.toHaveBeenCalled(); expect(external.recovery).not.toHaveBeenCalled();
  });

  it.each([
    ["items", { items: [{ productId: "cf", qty: 2 }] }],
    ["address", { address: { line1: "Different address", city: "Brooklyn", zip: "11211" } }],
    ["date", { pickupDate: "2099-01-01" }],
    ["payment", { paymentMethod: "zelle" }],
    ["phone", { customerPhone: "2125559999" }],
    ["contact", { guestContact: { email: "other@example.test" } }],
    ["note", { notes: "Different note" }],
  ])("does not replay a legacy result after changing %s", async (_name, over) => {
    const saved = await committed(true, "en");
    const before = (await saved.ref.get()).data();
    const response = await post(over as Record<string, unknown>);
    expect(response.status).toBe(409);
    expect(await response.json()).not.toHaveProperty("clientSecret");
    expect((await saved.ref.get()).data()).toEqual(before);
    expect((await db.collection("orders").get()).size).toBe(1);
    expect(external.create).not.toHaveBeenCalled(); expect(external.recovery).not.toHaveBeenCalled();
  });

  it("keeps a different UID or request ID outside the legacy response namespace", async () => {
    await committed(false, "es");
    for (const response of [await post({}, "another-customer"), await post({ requestId: "another-checkout-request-123456" })]) {
      expect(response.status).toBe(400);
      expect(await response.json()).not.toHaveProperty("clientSecret");
    }
    expect((await db.collection("orders").get()).size).toBe(1);
    expect(external.create).not.toHaveBeenCalled(); expect(external.recovery).not.toHaveBeenCalled();
  });

  it("new records ignore only retired top-level SMS fields and remain compatible with old tabs", async () => {
    const body = { ...currentBody(), requestId: REQUEST_ID, smsConsent: true, smsConsentLocale: "en", customerData: { smsConsent: "keep nested data" } };
    const result = await requests.claimOrderRequest(UID, body);
    const stored = (await result.request!.ref.get()).data();
    expect(stored?.fingerprint).toBe(hash(originalCanonical({ ...currentBody(), customerData: { smsConsent: "keep nested data" } })));
    expect(await requests.claimOrderRequest(UID, { ...body, smsConsent: false, smsConsentLocale: "es" })).toMatchObject({ busy: true });
    await expect(requests.claimOrderRequest(UID, { ...body, customerData: { smsConsent: "changed nested data" } })).rejects.toBeInstanceOf(requests.OrderRequestConflict);
  });

  it("keeps new SMS choices immutable during a retry", async () => {
    const body = { ...currentBody(), requestId: REQUEST_ID, smsConsent: false, smsConsentLocale: "en", smsConsentVersion: "order-sms-2026-10-11" };
    await requests.claimOrderRequest(UID, body);
    await expect(requests.claimOrderRequest(UID, { ...body, smsConsent: true })).rejects.toBeInstanceOf(requests.OrderRequestConflict);
    expect(await requests.claimOrderRequest(UID, body)).toMatchObject({ busy: true });
  });

  it("replays an old committed order from an unchecked restored form without adding consent", async () => {
    const saved = await committed(true, "en");
    const response = await post({ smsConsent: false, smsConsentLocale: "en", smsConsentVersion: "order-sms-2026-10-11" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(saved.response);
    expect((await db.doc(`orders/${saved.orderId}`).get()).data()).not.toHaveProperty("smsConsent");
    const changed = await post({ smsConsent: true, smsConsentLocale: "en", smsConsentVersion: "order-sms-2026-10-11" });
    expect(changed.status).toBe(409);
  });

  it.each([["yes", "es"], [true, "fr"]])("rejects unsupported historical flag variants rather than guessing: %s/%s", async (consent, locale) => {
    const response = { orderId: "private-original", totalCents: 3000 };
    await seedLegacy(consent, String(locale), { response, status: 200 });
    const reply = await post();
    expect(reply.status).toBe(409);
    expect(await reply.json()).not.toHaveProperty("orderId");
    expect(external.recovery).not.toHaveBeenCalled();
  });
});
