import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
import { testOrderLinkKey } from "./orderLinkTestSupport";

const mail = vi.hoisted(() => ({ send: vi.fn(), geocode: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendOrderVerificationCode: mail.send }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => emulatorDb("manual-completion"),
  verifyAdmin: async (value: string | null) => value === "Bearer admin" ? { uid: "admin", email: "test@example.test" } : null,
}));
vi.mock("@/lib/audit", () => ({ auditLog: vi.fn(async () => {}), actorFrom: () => ({ uid: "admin", email: "test" }) }));
vi.mock("@/lib/gcal", () => ({ sincronizarEntregaEnSegundoPlano: vi.fn() }));
vi.mock("@/lib/direccionServer", () => ({
  comprobarDireccion: mail.geocode,
  textoDeDireccion: (o: object) => JSON.stringify(o),
}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
let db: FirebaseFirestore.Firestore;
let lib: typeof import("../manualOrderLink");
let route: typeof import("@/app/api/manual-order-complete/route");
let admin: typeof import("@/app/api/admin/manual-order-link/route");
let addressRoute: typeof import("@/app/api/admin/manual-order-address/route");
const id = "staff-order-123";
const base = "https://www.notacroissant.com";
const original = {
  orderNum: "NOT-0123", source: "manual", userId: "manual", customerName: "Alex",
  customerEmail: "alex@example.com", customerPhone: null, fulfillment: "delivery",
  address: { line1: "Old Street", line2: null, city: "New York", zip: "10001", instructions: null, lat: 40.7, lng: -73.9 },
  items: [{ name: "Medialunas", qty: 1, lineTotalCents: 3000 }],
  paymentMethod: "zelle", paymentStatus: "pending", totalCents: 3500,
  confirmedDate: "2026-10-26", status: 0, cancelledAt: null, zelleProofUrl: null,
};
const post = (body: unknown, auth?: string, cookie?: string) => new Request(`${base}/api/manual-order-complete`, {
  method: "POST", headers: { Origin: base, "Content-Type": "application/json", ...(auth ? { Authorization: auth } : {}), ...(cookie ? { Cookie: cookie } : {}) },
  body: JSON.stringify(body),
});
beforeAll(async () => {
  if (!enabled) return;
  db = emulatorDb("manual-completion");
  lib = await import("../manualOrderLink");
  route = await import("@/app/api/manual-order-complete/route");
  admin = await import("@/app/api/admin/manual-order-link/route");
  addressRoute = await import("@/app/api/admin/manual-order-address/route");
});
beforeEach(async () => {
  if (!enabled) return;
  mail.geocode.mockReset().mockResolvedValue({ precision: "exacta", state: "NY", county: "New York County", line1: "100 West St", city: "New York", zip: "10001", lat: 40.71, lng: -74.01 });
  for (const name of ["orders", "manualOrderLinks", "rateLimits", "orderLinkVerifications"]) await db.recursiveDelete(db.collection(name));
  await db.doc(`orders/${id}`).set(original);
});

describe.skipIf(!enabled)("staff address proposal coverage", () => {
  it("requires explicit approval for an outside-area NY proposal without changing payment", async () => {
    await db.doc(`orders/${id}`).update({ manualCustomerAddressPending: {
      line1: "12 Test St", line2: null, city: "Queens", zip: "11385", instructions: null,
    } });
    mail.geocode.mockResolvedValue({ precision: "aproximada", state: "NY", county: "Queens County" });
    expect((await addressRoute.POST(post({ orderId: id, action: "apply" }, "Bearer admin"))).status).toBe(400);
    expect((await db.doc(`orders/${id}`).get()).data()?.address).toEqual(original.address);
    expect((await addressRoute.POST(post({ orderId: id, action: "apply", deliveryAreaException: true }, "Bearer admin"))).status).toBe(200);
    expect((await db.doc(`orders/${id}`).get()).data()).toMatchObject({ deliveryAreaException: true,
      address: { line1: "12 Test St", city: "Queens" }, totalCents: original.totalCents, paymentStatus: original.paymentStatus });
  });
  it("does not allow an exception outside New York State", async () => {
    await db.doc(`orders/${id}`).update({ manualCustomerAddressPending: { line1: "12 Test St", city: "Jersey City", zip: "07302" } });
    mail.geocode.mockResolvedValue({ precision: "exacta", state: "NJ" });
    expect((await addressRoute.POST(post({ orderId: id, action: "apply", deliveryAreaException: true }, "Bearer admin"))).status).toBe(400);
    expect((await db.doc(`orders/${id}`).get()).data()?.address).toEqual(original.address);
  });
});

describe.skipIf(!enabled)("manual order completion link", () => {
  beforeEach(() => {
    vi.stubEnv("ORDER_LINK_VERIFICATION_SECRET", testOrderLinkKey);
    mail.send.mockReset().mockResolvedValue(true);
  });
  afterEach(() => vi.unstubAllEnvs());
  it("requires admin issuance, keeps a single active secret and reveals no secret in Firestore", async () => {
    expect((await admin.POST(post({ orderId: id }))).status).toBe(403);
    const r = await admin.POST(post({ orderId: id }, "Bearer admin"));
    expect(r.status).toBe(200);
    const { url } = await r.json();
    const [orderId, secret] = new URL(url).hash.slice(1).split(".");
    expect(orderId).toBe(id); expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = (await db.doc(`manualOrderLinks/${id}`).get()).data();
    expect(stored?.hash).not.toBe(secret); expect(JSON.stringify(stored)).not.toContain(secret);
    expect((await route.POST(post({ orderId: id, token: "wrong", action: "read" }))).status).toBe(403);
    expect((await route.POST(post({ orderId: id, token: secret, action: "read" }))).status).toBe(200);
    await admin.POST(post({ orderId: id, replaceExisting: true }, "Bearer admin"));
    expect((await route.POST(post({ orderId: id, token: secret, action: "read" }))).status).toBe(403);
  });
  it("updates only contact details, queues an address for staff and does not alter amount or payment", async () => {
    const { url } = await lib.issueManualOrderLink(id);
    const token = new URL(url).hash.split(".")[1];
    const change = { action: "save", orderId: id, token, customerName: "Alex Smith",
      customerPhone: "212 555 0100", customerEmail: "other@example.com",
      address: { line1: "100 West St", city: "New York", zip: "10001", instructions: "Lobby", line2: "4B" },
      note: "Please call me.",
    };
    expect((await route.POST(post(change))).status).toBe(403);
    expect((await route.POST(post({ orderId: id, token, action: "send-code", email: "other@example.com" }))).status).toBe(200);
    const [recipient, code] = mail.send.mock.calls[0];
    expect(recipient).toBe(original.customerEmail);
    const verification = await route.POST(post({ orderId: id, token, action: "verify-code", code }));
    expect(verification.status).toBe(200);
    const cookie = verification.headers.get("set-cookie")!.split(";")[0];
    expect((await route.POST(post(change, undefined, cookie))).status).toBe(200);
    const saved = (await db.doc(`orders/${id}`).get()).data()!;
    expect(saved.customerEmail).toBe("alex@example.com");
    expect(saved.manualCustomerAddressPending.line1).toBe("100 West St");
    expect(saved.address.line1).toBe("Old Street");
    expect(saved.totalCents).toBe(3500); expect(saved.paymentStatus).toBe("pending");
    expect(saved.confirmedDate).toBe("2026-10-26");

    expect((await addressRoute.POST(post({ orderId: id, action: "apply" }, "Bearer admin"))).status).toBe(200);
    const applied = (await db.doc(`orders/${id}`).get()).data()!;
    expect(applied.address.line1).toBe("100 West St");
    expect(applied.manualCustomerAddressPending).toBeNull();
    expect(applied.totalCents).toBe(3500);
  });
  it("expires stale links and can issue read-only access to refunded orders", async () => {
    const { url } = await lib.issueManualOrderLink(id), token = new URL(url).hash.split(".")[1];
    await db.doc(`manualOrderLinks/${id}`).update({ expiresAt: Date.now() - 1 });
    expect((await route.POST(post({ orderId: id, token, action: "read" }))).status).toBe(403);
    await db.doc(`orders/${id}`).update({ paymentStatus: "refunded" });
    expect((await admin.POST(post({ orderId: id }, "Bearer admin"))).status).toBe(200);
  });
});
