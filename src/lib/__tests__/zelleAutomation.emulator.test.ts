import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "../types";
import { zelleReceiptPath } from "../zelleReceiptPath";

vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
if (enabled) process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-nac-zelle-auto";
process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET = "nac.appspot.com";

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Emulator required");
    const app = getApps().find(a => a.name === "zelle-auto-test") ?? initializeApp({ projectId: "demo-nac-zelle-auto" }, "zelle-auto-test");
    return getFirestore(app);
  },
  verifyAdmin: async (token: string) => token === "Bearer admin" ? { uid: "admin1", email: "admin@example.com" } : null,
  verifyBearer: async (token: string) => token === "Bearer admin" ? { uid: "admin1", email: "admin@example.com" } : token === "Bearer customer" ? { uid: "customer1", email: "customer@example.com" } : null,
}));
const OCR = vi.fn(async (_url: string, _hash?: string | null): Promise<string | null> => "Zelle\nYou sent $35.00");
vi.mock("@/lib/vision", () => ({ textoDeImagen: (url: string, hash?: string | null) => OCR(url, hash), lecturaActiva: () => true }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "127.0.0.1", rateLimit: async () => ({ ok: true }) }));
const email = vi.fn(async (..._args: unknown[]) => true);
const push = vi.fn(async (..._args: unknown[]) => true);
vi.mock("@/lib/email", () => ({ sendEmail: (...args: unknown[]) => email(...args), zelleOrderConfirmedEmail: () => ({ subject: "Order confirmed", body: "Order confirmed" }), zelleProofReceivedEmail: () => ({ subject: "Proof received", html: "Proof received" }), paymentConfirmedEmail: () => ({ subject: "Payment confirmed", html: "Payment confirmed" }) }));
vi.mock("@/lib/push", () => ({ sendAdminPush: (...args: unknown[]) => push(...args) }));

let db: FirebaseFirestore.Firestore;
let adminPost: (req: Request) => Promise<Response>;
let customerPost: (req: Request) => Promise<Response>;
let paymentPost: (req: Request) => Promise<Response>;
let verifyPost: (req: Request) => Promise<Response>;
const hash = "a".repeat(64);
const urlFor = (uid: string, id: string) => `https://firebasestorage.googleapis.com/v0/b/nac.appspot.com/o/${encodeURIComponent(`zelle-proofs/${uid}/${id}/comprobante.jpg`)}?alt=media&token=test`;
const request = (token: string, body: unknown) => new Request("http://localhost/api/zelle-proof", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
const upload = (who: "admin" | "customer", id: string, extra: Record<string, unknown> = {}) => (who === "admin" ? adminPost : customerPost)(request(who, { orderId: id, url: urlFor(`${who}1`, id), sha256: hash, ...extra }));
const read = async (id: string) => (await db.doc(`orders/${id}`).get()).data() as Order;
async function seed(over: Partial<Order> = {}) {
  const ref = db.collection("orders").doc();
  await ref.set({ orderNum: "NAC-TEST01", userId: "customer1", customerName: "Test customer", customerEmail: "customer@example.com", items: [], status: 0, fulfillment: "pickup", totalCents: 3000, dozens: 1, paymentMethod: "zelle", paymentStatus: "pending", cancelledAt: null, zelleProofUrl: null, zelleMarkedSentAt: null, createdAt: Date.now(), ...over });
  return ref.id;
}

beforeAll(async () => {
  if (!enabled) return;
  const { adminDb } = await import("../firebase/admin");
  db = adminDb();
  ({ POST: adminPost } = await import("@/app/api/admin/orders/zelle-proof/route"));
  ({ POST: customerPost } = await import("@/app/api/orders/zelle-proof/route"));
  ({ POST: paymentPost } = await import("@/app/api/admin/orders/payment/route"));
  ({ POST: verifyPost } = await import("@/app/api/orders/verify-payment/route"));
});
beforeEach(async () => {
  OCR.mockReset(); OCR.mockResolvedValue(fullProof("$35.00")); email.mockClear(); push.mockClear();
  if (!enabled) return;
  const orders = await db.collection("orders").get();
  await Promise.all(orders.docs.map(d => d.ref.delete()));
  await db.doc("users/admin1").set({ role: "admin" });
  const claims = await db.collection("zelleReceiptClaims").get();
  await Promise.all(claims.docs.map(d => d.ref.delete()));
  await db.doc("config/store").set({ preordersOpen: true, zelleRecipient: "pay@example.com", zelleName: "Not a Croissant" });
});

describe.skipIf(!enabled)("automatic Zelle receipt processing", () => {
  it.each([["$120.00", "coincide"], ["$125.00", "de-mas"], ["$100.00", "no-coincide"]])("compares a package receipt %s with all four deliveries and never tips it", async (amount, state) => {
    OCR.mockResolvedValue(fullProof(amount));
    const id = await seed({ paymentStatus: "paid", tipCents: 0, tipSource: "manual", prepaidPlan: {
      id: "fixture-plan", deliveryNumber: 1, deliveryCount: 4, paidTotalCents: 12000, allocatedCents: 3000, paidAt: Date.now(), deliveries: [],
    } });
    expect((await upload("admin", id)).status).toBe(200);
    const order = await read(id);
    expect(order.zelleProofCheck).toBe(state);
    expect(order.tipCents).toBe(0);
    expect(order.totalCents).toBe(3000);
    expect(order.paymentStatus).toBe("paid");
    expect(order.zelleProofTipReview).toBe(amount === "$125.00");
  });

  it("accepts a new receipt version tied to this exact customer and order", async () => {
    const id = await seed();
    const object = zelleReceiptPath("customer1", id, "jpg");
    const url = `https://firebasestorage.googleapis.com/v0/b/nac.appspot.com/o/${encodeURIComponent(object)}?alt=media&token=test`;
    expect((await upload("customer", id, { url })).status).toBe(200);
    expect((await read(id)).zelleProofUrl).toBe(url);
  });

  it("preserves a verified receipt when a stale form submits a new version", async () => {
    const id = await seed({ paymentStatus: "paid" });
    const original = urlFor("customer1", id);
    await db.doc(`orders/${id}`).update({ zelleProofUrl: original, zelleProofSha256: hash, zelleProofRevision: "verified-original" });
    const object = zelleReceiptPath("customer1", id, "jpg");
    const replacement = `https://firebasestorage.googleapis.com/v0/b/nac.appspot.com/o/${encodeURIComponent(object)}?alt=media&token=replacement`;
    expect((await upload("customer", id, { url: replacement })).status).toBe(409);
    expect(await read(id)).toMatchObject({ paymentStatus: "paid", zelleProofUrl: original, zelleProofSha256: hash, zelleProofRevision: "verified-original" });
    expect(OCR).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();
  });

  it.each([undefined, "zelle-link"] as const)("flags the reported old, unrelated receipt and removes only an automatic tip (%s)", async checkoutMode => {
    OCR.mockResolvedValue("Zelle\nTo\nJOSE VENTURA\n917-935-9961\nFrom\nAdv Plus Banking - 1675\nAmount\n$50.00\nDate\nMay 07, 2024\nConfirmation #\nwvyc4i6sk");
    const id = await seed({ ...(checkoutMode ? { checkoutMode } : {}), tipCents: 2000, tipSource: "zelle-receipt", zelleProofUrl: urlFor("admin1", "old"), zelleProofSha256: hash });
    await db.doc(`orders/${id}`).update({ zelleProofUrl: urlFor("admin1", id) });
    await adminPost(request("admin", { orderId: id, revisar: true }));
    const order = await read(id);
    expect(order.zelleProofWarnings).toEqual(expect.arrayContaining(["recipient", "date", "order-code"]));
    expect(order.zelleProofReviewVersion).toBe(2);
    expect(order.tipCents ?? 0).toBe(0);
    expect(order.paymentStatus).toBe("pending");
    expect(order.zelleOrderConfirmedAt).toBeFalsy();
  });

  it.each([undefined, "zelle-link"] as const)("requires the order code even when every other detail matches (%s)", async checkoutMode => {
    const id = await seed({ ...(checkoutMode ? { checkoutMode, pickupDate: "2099-10-04" } : {}) });
    OCR.mockResolvedValue(fullProof("$35.00").replace("Memo: NAC-TEST01", ""));
    await upload("customer", id);
    const order = await read(id);
    expect(order.zelleProofWarnings).toContain("order-code");
    expect(order.tipCents ?? 0).toBe(0);
    expect(order.zelleProofTipReview).toBe(true);
    expect(order.zelleOrderConfirmedAt).toBeFalsy();
  });

  it("allows a different payer when the recipient and order code match", async () => {
    const id = await seed({ customerName: "Ana Customer" });
    OCR.mockResolvedValue(fullProof("$35.00", "OTHER123456", "From: Someone Else"));
    await upload("customer", id);
    expect(await read(id)).toMatchObject({ zelleProofWarnings: [], tipCents: 500, paymentStatus: "pending" });
  });

  it.each(["admin", "customer"] as const)("compares and records the surplus for %s uploads", async who => {
    const id = await seed();
    expect((await upload(who, id)).status).toBe(200);
    expect(await read(id)).toMatchObject({ zelleProofAmountCents: 3500, zelleProofCheck: "de-mas", tipCents: 500, tipSource: "zelle-receipt", totalCents: 3000, paymentStatus: "pending" });
    expect(OCR).toHaveBeenCalledWith(urlFor(`${who}1`, id), hash);
    const logs = await db.collection("auditLog").where("action", "==", "order.zelle-proof.tip").where("meta.orderId", "==", id).get();
    expect(logs.size).toBe(1);
    expect(logs.docs[0].data().meta.tipCents).toBe(500);
    if (who === "customer") { expect(email).toHaveBeenCalledOnce(); expect(push).toHaveBeenCalledOnce(); }
  });

  it.each([["You sent $30.00", "coincide"], ["You sent $20.00", "no-coincide"]])("never creates a tip or confirms payment for %s", async (text, state) => {
    OCR.mockResolvedValue(text);
    const id = await seed();
    await upload("customer", id);
    const order = await read(id);
    expect(order.zelleProofCheck).toBe(state);
    expect(order.tipCents ?? 0).toBe(0);
    expect(order.paymentStatus).toBe("pending");
  });

  it.each(["You sent $35.00\nPending", "You sent $35.00\nFailed", "You sent $335.00"])("leaves an uncertain or excessive surplus for review: %s", async text => {
    OCR.mockResolvedValue(text);
    const id = await seed();
    await upload("admin", id);
    const order = await read(id);
    expect(order.tipCents ?? 0).toBe(0);
    expect(order.zelleProofTipReview).toBe(true);
  });

  it("uses the transfer amount instead of the available balance", async () => {
    OCR.mockResolvedValue(fullProof("$35.00", "R4NY912345", "Available balance $9,500.00"));
    const id = await seed();
    await upload("customer", id);
    expect(await read(id)).toMatchObject({ zelleProofAmountCents: 3500, tipCents: 500 });
  });

  it("re-uploading and reviewing the same receipt never add the tip twice", async () => {
    const id = await seed();
    await upload("admin", id);
    await upload("admin", id);
    await adminPost(request("admin", { orderId: id, revisar: true }));
    expect((await read(id)).tipCents).toBe(500);
  });

  it("replacing or removing a receipt clears its automatic tip", async () => {
    const id = await seed();
    await upload("admin", id);
    OCR.mockResolvedValue("You sent $30.00");
    await upload("admin", id, { sha256: "b".repeat(64) });
    expect((await read(id)).tipCents ?? 0).toBe(0);
    OCR.mockResolvedValue("You sent $35.00");
    await upload("admin", id);
    await adminPost(request("admin", { orderId: id, url: null }));
    expect(await read(id)).toMatchObject({ tipCents: null, zelleProofAmountCents: null, zelleProofUrl: null });
  });

  it("preserves manual tips and remembers an explicit 'not a tip' correction", async () => {
    const id = await seed({ tipCents: 700 });
    await upload("admin", id);
    expect((await read(id)).tipCents).toBe(700);
    await paymentPost(request("admin", { orderId: id, tipCents: 0 }));
    await upload("admin", id);
    await adminPost(request("admin", { orderId: id, revisar: true }));
    expect(await read(id)).toMatchObject({ tipCents: null, tipSource: "manual" });
  });

  it("a slow old reading cannot overwrite a replacement at the same URL", async () => {
    const id = await seed();
    let release!: (text: string) => void;
    let entered!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    OCR.mockImplementationOnce(() => { entered(); return new Promise(resolve => { release = resolve; }); });
    const old = upload("customer", id);
    await started;
    OCR.mockResolvedValue(fullProof("$37.00"));
    await upload("customer", id, { sha256: "b".repeat(64) });
    release("You sent $39.00");
    await old;
    expect(await read(id)).toMatchObject({ zelleProofAmountCents: 3700, tipCents: 700, zelleProofSha256: "b".repeat(64) });
  });

  it("compares with the current total when the order changes during OCR", async () => {
    const id = await seed();
    OCR.mockImplementationOnce(async () => { await db.doc(`orders/${id}`).update({ totalCents: 3400 }); return fullProof("$35.00"); });
    await upload("admin", id);
    expect(await read(id)).toMatchObject({ totalCents: 3400, tipCents: 100 });
  });

  it("keeps a manual correction made while OCR was running", async () => {
    const id = await seed();
    OCR.mockImplementationOnce(async () => { await paymentPost(request("admin", { orderId: id, tipCents: 0 })); return fullProof("$35.00"); });
    await upload("admin", id);
    expect(await read(id)).toMatchObject({ tipSource: "manual" });
    expect((await read(id)).tipCents ?? 0).toBe(0);
  });

  it("does not apply a result after cancellation", async () => {
    const id = await seed();
    OCR.mockImplementationOnce(async () => { await db.doc(`orders/${id}`).update({ cancelledAt: 1 }); return fullProof("$35.00"); });
    await upload("admin", id);
    expect((await read(id)).tipCents ?? 0).toBe(0);
  });

  it.each([null, "Zelle\nYou sent $35.00\nYou sent $50.00"])("keeps unreadable or ambiguous proof without inventing an amount: %s", async text => {
    OCR.mockResolvedValue(text);
    const id = await seed();
    expect((await upload("customer", id)).status).toBe(200);
    const order = await read(id);
    expect(order.zelleProofUrl).toBeTruthy();
    expect(order.zelleProofAmountCents).toBeNull();
    expect(order.tipCents ?? 0).toBe(0);
  });

  it("keeps the proof if the OCR service fails", async () => {
    OCR.mockRejectedValue(new Error("OCR unavailable"));
    const id = await seed();
    expect((await upload("customer", id)).status).toBe(200);
    expect((await read(id)).zelleProofCheck).toBe("sin-revisar");
  });

  it("older uploads without a content hash stay compatible and require a tip review", async () => {
    const id = await seed();
    expect((await upload("customer", id, { sha256: null })).status).toBe(200);
    expect(await read(id)).toMatchObject({ zelleProofAmountCents: 3500, zelleProofTipReview: true });
    expect((await read(id)).tipCents ?? 0).toBe(0);
  });

  it.each(["admin", "customer"] as const)("flags the same receipt on another order without confirming either payment (%s)", async who => {
    const first = await seed();
    const second = await seed();
    await upload(who, first);
    await upload(who, second);
    expect(await read(first)).toMatchObject({ paymentStatus: "pending" });
    expect(await read(second)).toMatchObject({ zelleProofWarnings: ["duplicate"], paymentStatus: "pending", zelleProofTipReview: true });
    expect((await read(second)).tipCents ?? 0).toBe(0);
    OCR.mockResolvedValue(fullProof("$35.00", "NEW1234567"));
    await upload(who, second, { sha256: "b".repeat(64) });
    expect(await read(second)).toMatchObject({ zelleProofWarnings: [], tipCents: 500, paymentStatus: "pending" });
  });

  it.each([["Pending", "pending"], ["Cancelled", "failed"], ["Payment request", "pending"]])("warns about %s even when the amount is exact", async (label, warning) => {
    OCR.mockResolvedValue(fullProof("$30.00", "R4NY912345", label));
    const id = await seed();
    await upload("customer", id);
    expect(await read(id)).toMatchObject({ zelleProofWarnings: [warning], zelleProofAmountCents: 3000, paymentStatus: "pending" });
  });

  it("requires an explicit bank confirmation and rejects a changed total or receipt", async () => {
    const id = await seed({ zelleProofRevision: "current" });
    for (const patch of [{}, { bankConfirmed: true, expectedTotalCents: 2900, proofRevision: "current" }, { bankConfirmed: true, expectedTotalCents: 3000, proofRevision: "old" }]) {
      const response = await verifyPost(request("admin", { orderId: id, ...patch }));
      expect(response.status).toBeGreaterThanOrEqual(400);
      expect((await read(id)).paymentStatus).toBe("pending");
    }
    expect(email).not.toHaveBeenCalled();
  });

  it("confirms a bank-checked Zelle only once under concurrent clicks", async () => {
    const id = await seed();
    const confirm = () => verifyPost(request("admin", { orderId: id, bankConfirmed: true, expectedTotalCents: 3000, proofRevision: null }));
    const results = await Promise.all([confirm(), confirm()]);
    expect(results.every(r => r.status === 200)).toBe(true);
    expect((await read(id)).paymentStatus).toBe("paid");
    expect(email).toHaveBeenCalledOnce();
    const logs = await db.collection("auditLog").where("action", "==", "payment.verify").where("meta.orderId", "==", id).get();
    expect(logs.size).toBe(1);
    expect(logs.docs[0].data().meta.bankConfirmed).toBe(true);
  });

  it("refuses bank confirmation for other roles, card payments and closed orders", async () => {
    for (const patch of [{ cancelledAt: 1 }, { paymentStatus: "refunded" as const }, { paymentMethod: "card" as const }]) {
      const id = await seed(patch);
      const response = await verifyPost(request("admin", { orderId: id, bankConfirmed: true, expectedTotalCents: 3000 }));
      expect(response.status).toBe(409);
      expect((await read(id)).paymentStatus).not.toBe("paid");
    }
    const id = await seed();
    expect((await verifyPost(request("customer", { orderId: id, bankConfirmed: true, expectedTotalCents: 3000 }))).status).toBe(403);
    expect((await verifyPost(request("none", { orderId: id }))).status).toBe(401);
    expect(email).not.toHaveBeenCalled();
  });

  it("enforces ownership, roles, closed orders, hash format and receipt paths", async () => {
    const id = await seed();
    const deniedAdmin = await adminPost(request("customer", { orderId: id, url: urlFor("customer1", id) }));
    expect(deniedAdmin.status).toBe(403);
    const anonymous = await customerPost(request("none", { orderId: id }));
    expect(anonymous.status).toBe(401);
    const other = await upload("customer", await seed({ userId: "other" }));
    expect(other.status).toBe(403);
    const paid = await upload("customer", await seed({ paymentStatus: "paid" }));
    expect(paid.status).toBe(409);
    const cancelled = await upload("customer", await seed({ cancelledAt: 1 }));
    expect(cancelled.status).toBe(409);
    for (const extra of [
      { sha256: "bad" },
      { url: urlFor("other", id) },
      { url: urlFor("customer1", id).replace("nac.appspot.com", "other.appspot.com") },
      { orderId: "../bad" },
    ]) {
      const response = await upload("customer", id, extra);
      expect(response.status).toBe(400);
    }
    expect(OCR).not.toHaveBeenCalled();
  });
});

const fullProof = (amount = "$30.00", reference = "R4NY912345", extra = "") => `Zelle\nYou sent ${amount}\nTo: pay@example.com\n${new Date().toISOString().slice(0, 10)}\nConfirmation number: ${reference}\nMemo: NAC-TEST01\n${extra}`;
const linkSeed = (patch: Partial<Order> = {}) => seed({ checkoutMode: "zelle-link", pickupDate: "2099-10-04", confirmedDate: null, timeSlot: "morning", items: [{ productId: "cf", name: "Clásicas", unit: "dozen", qty: 1, unitPriceCents: 3000, lineTotalCents: 3000, emoji: "" }], ...patch });

describe.skipIf(!enabled)("Zelle link order confirmation", () => {
  it("confirms a pickup and releases it for preparation without settling bank payment", async () => {
    OCR.mockResolvedValue(fullProof());
    const id = await linkSeed();
    const response = await upload("customer", id);
    expect(await response.json()).toMatchObject({ confirmed: true });
    const order = { ...await read(id), id };
    expect(order).toMatchObject({ confirmedDate: "2099-10-04", paymentStatus: "pending" });
    expect(order.zelleOrderConfirmedAt).toBeGreaterThan(0);
    const { toKitchenOrder } = await import("../kitchen");
    expect(toKitchenOrder(order, {}, { kinds: {}, trayCapacity: 24 }, "", "version", "staff", false)).toMatchObject({ stage: "review", paid: false, approved: false });
    expect(email).toHaveBeenCalledOnce();
    expect(email).toHaveBeenCalledWith(expect.objectContaining({ subject: "Order confirmed" }));
  });

  it("requires staff approval before accepting delivery proof", async () => {
    OCR.mockResolvedValue(fullProof());
    const id = await linkSeed({ fulfillment: "delivery" });
    expect((await upload("customer", id)).status).toBe(409);
    expect(OCR).not.toHaveBeenCalled();
    await db.doc(`orders/${id}`).update({ confirmedDate: "2099-10-04" });
    expect(await (await upload("customer", id)).json()).toMatchObject({ confirmed: true });
    expect((await read(id)).paymentStatus).toBe("pending");
  });

  it.each([
    [fullProof("$20.00"), undefined], [fullProof("$30.00", "R4NY912345", "Pending"), "pending"],
    [fullProof().replace("pay@example.com", "other@example.com"), "recipient"],
    [fullProof().replace(new Date().toISOString().slice(0, 10), "2020-01-01"), "date"],
    [fullProof().replace("Confirmation number: R4NY912345", ""), "reference"],
  ])("keeps incorrect evidence for staff review", async (text, warning) => {
    OCR.mockResolvedValue(text!);
    const id = await linkSeed();
    expect(await (await upload("customer", id)).json()).toMatchObject({ confirmed: false });
    const order = await read(id);
    expect(order.zelleOrderConfirmedAt).toBeNull();
    expect(order.paymentStatus).toBe("pending");
    if (warning) expect(order.zelleProofWarnings).toContain(warning);
  });

  it("rejects another image of a transaction already assigned to an order", async () => {
    OCR.mockResolvedValue(fullProof());
    const first = await linkSeed(), second = await linkSeed();
    expect(await (await upload("customer", first)).json()).toMatchObject({ confirmed: true });
    expect(await (await upload("customer", second, { sha256: "b".repeat(64) })).json()).toMatchObject({ confirmed: false });
    expect((await read(second)).zelleProofWarnings).toContain("duplicate");
  });

  it("serializes concurrent claims on the same transfer", async () => {
    OCR.mockResolvedValue(fullProof());
    const first = await linkSeed(), second = await linkSeed();
    const responses = await Promise.all([upload("customer", first), upload("customer", second, { sha256: "b".repeat(64) })]);
    const results = await Promise.all(responses.map(r => r.json()));
    expect(results.filter(r => r.confirmed)).toHaveLength(1);
    expect(email.mock.calls.filter(args => (args[0] as { subject: string }).subject === "Order confirmed")).toHaveLength(1);
  });

  it("does not confirm a blocked pickup date", async () => {
    OCR.mockResolvedValue(fullProof());
    await db.doc("config/store").update({ blockedDates: ["2099-10-04"] });
    const id = await linkSeed();
    expect(await (await upload("customer", id)).json()).toMatchObject({ confirmed: false });
    expect((await read(id)).zelleProofWarnings).toContain("availability");
  });

  it("does not send repeated confirmations and invalidates a replaced proof", async () => {
    OCR.mockResolvedValue(fullProof());
    const id = await linkSeed();
    await upload("customer", id);
    await upload("customer", id);
    expect(email).toHaveBeenCalledOnce();
    OCR.mockResolvedValue(fullProof("$20.00"));
    await upload("customer", id, { sha256: "b".repeat(64) });
    expect((await read(id)).zelleOrderConfirmedAt).toBeNull();
  });

  it("keeps the Zelle-only restriction at the payment API", async () => {
    const { POST } = await import("@/app/api/orders/pay/route");
    const id = await linkSeed({ confirmedDate: "2099-10-04" });
    const response = await POST(request("customer", { orderId: id, method: "card" }));
    expect(response.status).toBe(400);
    expect((await read(id)).paymentMethod).toBe("zelle");
  });
});
