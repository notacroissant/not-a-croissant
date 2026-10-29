import { beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => emulatorDb("coupon-admin"),
  verifyAdmin: async () => ({ uid: "admin", email: "admin@example.test" }),
}));
vi.mock("@/lib/audit", () => ({ auditLog: async () => {}, actorFrom: () => ({ uid: "admin" }) }));
import { POST, DELETE } from "@/app/api/admin/coupons/route";
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const payload = { code: "PARTNER5", type: "fixed", value: 500, active: false, minCents: 3000, usageLimit: 20, partner: "Partner", startsAt: null, expiresAt: null };
const save = (body: unknown) => POST(new Request("https://example.test/api/admin/coupons", { method: "POST", body: JSON.stringify(body) }));
beforeEach(async () => {
  if (!enabled) return;
  for (const collection of ["coupons", "orders"]) {
    const all = await emulatorDb("coupon-admin").collection(collection).get();
    await Promise.all(all.docs.map(d => d.ref.delete()));
  }
});
describe.skipIf(!enabled)("coupon administration safety", () => {
  it("persists the account selector, preserves omitted policies and allows returning to guests", async () => {
    expect((await save({ ...payload, requireAccount: true })).status).toBe(200);
    expect((await save({ ...payload, editOnly: true })).status).toBe(200);
    const ref = emulatorDb("coupon-admin").doc("coupons/PARTNER5");
    expect((await ref.get()).data()?.requireAccount).toBe(true);
    expect((await save({ ...payload, requireAccount: false, editOnly: true })).status).toBe(200);
    expect((await ref.get()).data()?.requireAccount).toBe(false);
    expect((await save({ ...payload, requireAccount: "false", editOnly: true })).status).toBe(400);
  });
  it("saves a repeatable discount with a first-purchase gift independently and preserves that rule on partial edits", async () => {
    expect((await save({ ...payload, gifts: [{ productId: "cf", units: 1 }], firstPurchaseOnly: false, giftsFirstPurchaseOnly: true, perCustomerLimit: 0 })).status).toBe(200);
    expect((await save({ ...payload, editOnly: true })).status).toBe(200);
    expect((await emulatorDb("coupon-admin").doc("coupons/PARTNER5").get()).data()).toMatchObject({ firstPurchaseOnly: false, giftsFirstPurchaseOnly: true, perCustomerLimit: 0, value: 500 });
  });
  it("saves combined benefits and preserves them when an older editor omits the new fields", async () => {
    expect((await save({ ...payload, gifts: [{ productId: "cf", units: 1 }], freeShipping: true, firstPurchaseOnly: true, perCustomerLimit: 1, maxDiscountCents: 500, discountProductIds: ["cf"], fulfillment: "pickup" })).status).toBe(200);
    expect((await save({ ...payload, value: 600, editOnly: true })).status).toBe(200);
    expect((await emulatorDb("coupon-admin").doc("coupons/PARTNER5").get()).data()).toMatchObject({ value: 600, gifts: [{ productId: "cf", units: 1 }], freeShipping: true, firstPurchaseOnly: true, perCustomerLimit: 1, maxDiscountCents: 500, discountProductIds: ["cf"], fulfillment: "pickup" });
  });
  it("supports gift-only offers but refuses an offer with no benefit", async () => {
    expect((await save({ ...payload, type: "none", value: 0, gifts: [{ productId: "cf", units: 1 }] })).status).toBe(200);
    expect((await save({ ...payload, type: "none", value: 0, gifts: [], freeShipping: false, editOnly: true })).status).toBe(400);
    expect((await save({ ...payload, gifts: [{ productId: "invented", units: 1 }], editOnly: true })).status).toBe(400);
  });
  it("creates a paused partner coupon and prevents accidental overwrite", async () => {
    expect((await save({ ...payload, createOnly: true })).status).toBe(200);
    expect((await save({ ...payload, value: 900, createOnly: true })).status).toBe(409);
    expect((await emulatorDb("coupon-admin").doc("coupons/PARTNER5").get()).data()).toMatchObject({ value: 500, active: false, partner: "Partner", usedCount: 0 });
  });
  it("editing concurrently with redemption never resets the usage count", async () => {
    await save(payload);
    const db = emulatorDb("coupon-admin"), ref = db.doc("coupons/PARTNER5");
    await ref.update({ usedCount: 7 });
    await Promise.all([
      save({ ...payload, value: 600, editOnly: true }),
      db.runTransaction(async tx => { const snap = await tx.get(ref); tx.update(ref, { usedCount: snap.data()!.usedCount + 1 }); }),
    ]);
    expect((await ref.get()).data()).toMatchObject({ usedCount: 8, value: 600 });
  });
  it("refuses deleting a used coupon but allows pausing it", async () => {
    await save(payload);
    const ref = emulatorDb("coupon-admin").doc("coupons/PARTNER5");
    await ref.update({ usedCount: 1 });
    expect((await DELETE(new Request("https://example.test/api/admin/coupons?code=PARTNER5"))).status).toBe(409);
    expect((await save({ ...payload, editOnly: true })).status).toBe(200);
    expect((await ref.get()).data()?.usedCount).toBe(1);
  });
  it("preserves history when a cancelled order released the last reservation", async () => {
    await save(payload);
    await emulatorDb("coupon-admin").doc("orders/cancelled").set({ couponCode: "PARTNER5", cancelledAt: 100, paymentStatus: "pending" });
    expect((await DELETE(new Request("https://example.test/api/admin/coupons?code=PARTNER5"))).status).toBe(409);
    expect((await emulatorDb("coupon-admin").doc("coupons/PARTNER5").get()).exists).toBe(true);
  });
  it.each([null, [], { ...payload, code: "A/B" }, { ...payload, value: -5 }, { ...payload, type: "percent", value: 150 }, { ...payload, startsAt: 200, expiresAt: 100 }])("rejects malformed settings", async value => {
    expect((await save(value)).status).toBe(400);
    expect((await emulatorDb("coupon-admin").collection("coupons").get()).empty).toBe(true);
  });
});
