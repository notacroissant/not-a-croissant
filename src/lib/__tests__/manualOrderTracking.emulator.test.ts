import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
import { testManualLinkHash, testOrderLinkCookie, testOrderLinkKey } from "./orderLinkTestSupport";
vi.mock("@/lib/email", () => ({ sendOrderVerificationCode: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("manual-tracking") }));
vi.mock("@/lib/push", () => ({ sendAdminPush: vi.fn(async () => {}) }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
let db: FirebaseFirestore.Firestore, lib: typeof import("../manualOrderLink"), route: typeof import("@/app/api/manual-order-complete/route");
const original = { id: "track", orderNum: "NOT-TRACK", source: "manual", userId: "manual", customerName: "Test", customerEmail: "test@example.test", customerPhone: "2125550100", status: 0, paymentMethod: "zelle", paymentStatus: "pending", fulfillment: "pickup", totalCents: 3000, deliveryFeeCents: 0, pickupDate: "2026-10-25", confirmedDate: null, items: [{ name: "Classics", unit: "dozen", qty: 1, lineTotalCents: 3000 }], adminNote: "NEVER PUBLIC" };
const request = (token: string, action = "read", verified = true) => new Request("https://www.notacroissant.com/api/manual-order-complete", { method: "POST", headers: { ...(verified ? { Cookie: testOrderLinkCookie("manual", original, testManualLinkHash(token)) } : {}), Origin: "https://www.notacroissant.com", "Content-Type": "application/json" }, body: JSON.stringify({ orderId: "track", token, action, customerName: "Test Customer", customerEmail: "test@example.test", customerPhone: "2125550100" }) });
beforeAll(async () => { if (!enabled) return; db = emulatorDb("manual-tracking"); lib = await import("../manualOrderLink"); route = await import("@/app/api/manual-order-complete/route"); });
beforeEach(async () => { if (!enabled) return; for (const collection of ["orders", "manualOrderLinks", "rateLimits"]) await db.recursiveDelete(db.collection(collection)); await db.doc("orders/track").set(original); });
describe.skipIf(!enabled)("manual order tracking access", () => {
  beforeEach(() => vi.stubEnv("ORDER_LINK_VERIFICATION_SECRET", testOrderLinkKey));
  it("requires order verification for delivery photos, even with the email link", async () => {
    const at = Date.now();
    await db.doc("orders/track").update({ fulfillment:"delivery", status:4, statusEditedAt:at, deliveryPhotoAt:at });
    await db.doc("deliveryPhotos/track").set({at, expiresAt:at + 100000, bytes:Buffer.from("sample")});
    const issued = await lib.issueManualOrderLink("track", false, original.customerEmail), token = new URL(issued.url).hash.split(".")[1];
    expect((await route.POST(request(token, "delivery-photo", false))).status).toBe(403);
    expect((await route.POST(request(token, "delivery-photo"))).status).toBe(200);
    await db.doc("orders/track").update({cancelledAt: at});
    expect((await route.POST(request(token, "delivery-photo"))).status).toBe(404);
  });
  it("shows a limited status and blocks writes when the original link is forwarded", async () => {
    const issued = await lib.issueManualOrderLink("track"), token = new URL(issued.url).hash.split(".")[1];
    const read = await route.POST(request(token, "read", false));
    expect(await read.json()).toEqual({
      verified: false, canVerify: true, tracking: { orderNum: "NOT-TRACK", status: 0, fulfillment: "pickup", cancelled: false },
    });
    const write = await route.POST(request(token, "save", false));
    expect(write.status).toBe(403);
    expect((await db.doc("orders/track").get()).data()?.customerName).toBe(original.customerName);
  });
  afterEach(() => vi.unstubAllEnvs());
  it("reveals private pickup details only through a valid link after payment", async () => {
    vi.stubEnv("PRIVATE_PICKUP_ADDRESS", "10 Private Test St, New York, NY");
    const issued = await lib.issueManualOrderLink("track"), token = new URL(issued.url).hash.split(".")[1];
    expect((await (await route.POST(request(token))).json()).pickupDetails).toBeNull();
    const denied = await route.POST(request("z".repeat(43)));
    expect(denied.status).toBe(403); expect(await denied.text()).not.toContain("10 Private Test St");
    await db.doc("orders/track").update({ paymentStatus: "paid" });
    const paid = await (await route.POST(request(token))).json();
    expect(paid.pickupDetails.address).toBe("10 Private Test St, New York, NY");
    await db.doc("orders/track").update({ fulfillment: "delivery" });
    expect((await (await route.POST(request(token))).json()).pickupDetails).toBeNull();
    await db.doc("orders/track").update({ fulfillment: "pickup", paymentStatus: "refunded" });
    expect((await (await route.POST(request(token))).json()).pickupDetails).toBeNull();
  });
  it("returns current order state on each read without exposing internal information", async () => {
    const issued = await lib.issueManualOrderLink("track"), token = new URL(issued.url).hash.split(".")[1];
    const first = await route.POST(request(token)); expect(first.status).toBe(200); expect(first.headers.get("cache-control")).toContain("no-store");
    expect(await first.json()).toMatchObject({ status: 0, confirmedDate: null, paymentStatus: "pending" });
    await db.doc("orders/track").update({ status: 2, confirmedDate: "2026-10-25", paymentStatus: "paid" });
    const second = await (await route.POST(request(token))).json(); expect(second).toMatchObject({ status: 2, confirmedDate: "2026-10-25", paymentStatus: "paid", canUploadProof: false }); expect(JSON.stringify(second)).not.toContain("NEVER PUBLIC");
  });
  it("allows reading cancelled/refunded orders while rejecting data changes", async () => {
    await db.doc("orders/track").update({ cancelledAt: 123, paymentStatus: "refunded" });
    const issued = await lib.issueManualOrderLink("track"), token = new URL(issued.url).hash.split(".")[1];
    expect(await (await route.POST(request(token))).json()).toMatchObject({ cancelled: true, paymentStatus: "refunded", canEditDetails: false, canUploadProof: false });
    expect((await route.POST(request(token, "save"))).status).toBe(403);
    expect((await db.doc("orders/track").get()).data()?.customerName).toBe("Test");
  });
  it("does not edit an in-transit or delivered order even with a valid view link", async () => {
    const issued = await lib.issueManualOrderLink("track"), token = new URL(issued.url).hash.split(".")[1];
    for (const status of [3, 4]) { await db.doc("orders/track").update({ status }); expect((await route.POST(request(token, "save"))).status).toBe(409); }
  });
  it("rejects stale links after rotation and does not grant access to nonmanual orders", async () => {
    const issued = await lib.issueManualOrderLink("track"), token = new URL(issued.url).hash.split(".")[1];
    await lib.issueManualOrderLink("track", true); expect((await route.POST(request(token))).status).toBe(403);
    const current = await lib.issueManualOrderLink("track", true), next = new URL(current.url).hash.split(".")[1];
    await db.doc("orders/track").update({ userId: "another-account" }); expect((await route.POST(request(next))).status).toBe(403);
  });
});

