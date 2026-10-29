import { beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
vi.mock("server-only", () => ({}));
const identity = vi.hoisted(() => ({ uid: "buyer", guest: false, verified: true }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("promo-preview"), verifyBearer: async (header: string | null) => header ? { uid: identity.uid, guest: identity.guest } : null }));
vi.mock("@/lib/verifiedCustomerAccount", () => ({ verifiedCustomerAccount: async () => identity.verified ? ({ uid: identity.uid, email: "buyer@example.test" }) : null }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: async () => ({ ok: true }), clientIp: () => "test", tooManyRequests: () => new Response(null, { status: 429 }) }));
import { GET } from "@/app/api/coupons/validate/route";
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const validate = (query: Record<string, string> = {}, auth = false) => GET(new Request("https://example.test/api/coupons/validate?" + new URLSearchParams({ code: "COMBO5", itemsCents: "3000", feeCents: "0", fulfillment: "pickup", cart: JSON.stringify([{ productId: "cf", qty: 1 }]), ...query }), { headers: auth ? { Authorization: "Bearer buyer" } : {} }));
beforeEach(async () => {
  identity.uid = "buyer"; identity.guest = false; identity.verified = true;
  if (!enabled) return;
  const db = emulatorDb("promo-preview");
  for (const collection of ["coupons", "products", "orders", "customerFirstPayments", "referralRedemptions", "promotionCustomerUses"]) {
    const docs = await db.collection(collection).get();
    await Promise.all(docs.docs.map(d => d.ref.delete()));
  }
  await db.doc("coupons/COMBO5").set({ active: true, type: "fixed", value: 500, gifts: [{ productId: "cf", units: 1 }] });
});
describe.skipIf(!enabled)("promotion preview from the public validation API", () => {
  it("requires a registered verified identity only when configured, and permits switching back", async () => {
    const ref = emulatorDb("promo-preview").doc("coupons/COMBO5");
    await ref.update({ requireAccount: true });
    expect(await (await validate()).json()).toMatchObject({ valid: false, requiresAccount: true });
    identity.uid = "guest_verified"; identity.guest = true;
    expect(await (await validate({}, true)).json()).toMatchObject({ valid: false, requiresAccount: true });
    identity.uid = "buyer"; identity.guest = false; identity.verified = false;
    expect(await (await validate({}, true)).json()).toMatchObject({ valid: false, requiresAccount: true });
    identity.verified = true;
    expect(await (await validate({}, true)).json()).toMatchObject({ valid: true });
    await ref.update({ requireAccount: false });
    expect(await (await validate()).json()).toMatchObject({ valid: true });
  });
  it("keeps $5 off after the first payment while removing only the welcome gift", async () => {
    const db = emulatorDb("promo-preview");
    await db.doc("coupons/COMBO5").update({ giftsFirstPurchaseOnly: true });
    expect(await (await validate({}, true)).json()).toMatchObject({ valid: true, discountCents: 500, gifts: [{ giftUnits: 1 }] });
    await db.doc("orders/previous-paid").set({ userId: "buyer", customerEmail: "buyer@example.test", paymentStatus: "paid", chargedCents: 3000 });
    expect(await (await validate({}, true)).json()).toMatchObject({ valid: true, discountCents: 500, gifts: [] });
  });
  it("shows the same money and physical gift that the authoritative order reserves", async () => {
    expect(await (await validate({ itemsCents: "1" })).json()).toMatchObject({ valid: true, discountCents: 500, gifts: [{ productId: "cf", giftUnits: 1, qty: 1 / 12, lineTotalCents: 0 }] });
  });
  it("supports a gift-only offer with no monetary discount", async () => {
    await emulatorDb("promo-preview").doc("coupons/COMBO5").update({ type: "none", value: 0 });
    expect(await (await validate()).json()).toMatchObject({ valid: true, discountCents: 0, gifts: [{ giftUnits: 1 }] });
  });
  it("uses trusted product prices for the minimum and discount scope", async () => {
    await emulatorDb("promo-preview").doc("coupons/COMBO5").update({ minCents: 4000, discountProductIds: ["dl"] });
    expect(await (await validate({ itemsCents: "99999999" })).json()).toMatchObject({ valid: false });
    await emulatorDb("promo-preview").doc("coupons/COMBO5").update({ minCents: 0, freeShipping: true, maxDiscountCents: 300 });
    expect(await (await validate({ feeCents: "1000", fulfillment: "delivery", cart: JSON.stringify([{ productId: "cf", qty: 1 }, { productId: "dl", qty: 1 }]) })).json()).toMatchObject({ valid: true, discountCents: 1300 });
  });
  it("requires a verified account for first-purchase offers and rejects customers with a previous payment", async () => {
    const db = emulatorDb("promo-preview");
    await db.doc("coupons/COMBO5").update({ firstPurchaseOnly: true });
    expect(await (await validate()).json()).toMatchObject({ valid: false });
    expect(await (await validate({}, true)).json()).toMatchObject({ valid: true });
    await db.doc("orders/previous-unpaid").set({ userId: "buyer", customerEmail: "buyer@example.test", paymentStatus: "pending", totalCents: 3000 });
    expect(await (await validate({}, true)).json()).toMatchObject({ valid: true });
    await db.doc("orders/previous-paid").set({ userId: "buyer", customerEmail: "buyer@example.test", paymentStatus: "paid", chargedCents: 3000 });
    expect(await (await validate({}, true)).json()).toMatchObject({ valid: false });
  });
  it("accepts verified guests but rejects the same email's prior payment from a new guest session", async () => {
    const db = emulatorDb("promo-preview");
    identity.uid = "guest_new"; identity.guest = true; identity.verified = false;
    await db.doc("coupons/COMBO5").update({ firstPurchaseOnly: true });
    expect(await (await validate({}, true)).json()).toMatchObject({ valid: false, requiresEmailVerification: true });
    identity.verified = true;
    expect(await (await validate({}, true)).json()).toMatchObject({ valid: true });
    await db.doc("orders/previous-guest-paid").set({ userId: "guest_old", customerEmail: "buyer@example.test", paymentStatus: "paid", chargedCents: 3000 });
    expect(await (await validate({}, true)).json()).toMatchObject({ valid: false });
  });

});

