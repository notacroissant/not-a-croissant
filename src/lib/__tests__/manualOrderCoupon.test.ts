import { describe, expect, it } from "vitest";
import { couponFromData } from "../coupon";
import { quoteManualCoupon } from "../manualOrderCoupon";
import type { OrderItem } from "../types";

const bundle = couponFromData("THANKSNOT35", {
  type: "fixed", value: 100, active: true, createdAt: 1,
  bundle: { priceCents: 3500, deliveryDate: "2026-11-26", classicProductId: "cf", filledProductIds: ["dl", "jq"] },
});
const items: OrderItem[] = [
  { productId: "cf", name: "Clásicas", emoji: "", unit: "dozen", qty: .5, unitPriceCents: 3000, lineTotalCents: 1500 },
  { productId: "dl", name: "Dulce de leche", emoji: "", unit: "unit", qty: 6, unitPriceCents: 475, lineTotalCents: 2850 },
];
const base = { coupon: bundle, items, itemsCents: 4350, deliveryFeeCents: 700,
  fulfillment: "delivery" as const, date: "2026-11-26", wholesale: false, prepaid: false, now: Date.parse("2026-11-05") };

describe("manual order coupon guard", () => {
  it("quotes a complete Thanksgiving combo without discounting delivery", () => {
    expect(quoteManualCoupon(base)).toEqual({ valid: true, discountCents: 850 });
  });
  it("quotes two combos, $70 + delivery", () => {
    const double = [ { ...items[0], qty: 1, lineTotalCents: 3000 }, { ...items[1], qty: 12, lineTotalCents: 5700 } ];
    expect(quoteManualCoupon({ ...base, items: double, itemsCents: 8700 })).toMatchObject({ valid: true, discountCents: 1700 });
  });
  it("allows Thanksgiving pickup with no shipping fee and keeps the November 26 date", () => {
    const pickup = { ...base, fulfillment: "pickup" as const, deliveryFeeCents: 0 };
    expect(quoteManualCoupon(pickup)).toEqual({ valid: true, discountCents: 850 });
    expect(pickup.itemsCents - quoteManualCoupon(pickup).discountCents).toBe(3500);
    expect(quoteManualCoupon({ ...pickup, date: "2026-11-25" }).valid).toBe(false);
  });
  it("does not allow pickup for unrelated delivery-only coupons", () => {
    const deliveryOnly = couponFromData("DELIVERY10", { type: "percent", value: 10, active: true, fulfillment: "delivery" });
    expect(quoteManualCoupon({ ...base, coupon: deliveryOnly, fulfillment: "pickup", deliveryFeeCents: 0 }).valid).toBe(false);
  });
  it("rejects invalid date, wrong quantities and non-eligible goods", () => {
    expect(quoteManualCoupon({ ...base, date: "2026-11-25" }).valid).toBe(false);
    expect(quoteManualCoupon({ ...base, items: items.slice(0, 1) }).valid).toBe(false);
    expect(quoteManualCoupon({ ...base, items: [...items, { ...items[1], productId: "cp" }] }).valid).toBe(false);
  });
  it("blocks wholesale and prepaid stacking", () => {
    expect(quoteManualCoupon({ ...base, wholesale: true }).valid).toBe(false);
    expect(quoteManualCoupon({ ...base, prepaid: true }).valid).toBe(false);
  });
  it("does not bypass account, first-order, referral, gift or limited-use policies", () => {
    for (const patch of [{ requireAccount: true }, { firstPurchaseOnly: true }, { perCustomerLimit: 1 },
      { gifts: [{ productId: "cf", units: 1 }] }, { usageLimit: 1 }]) {
      expect(quoteManualCoupon({ ...base, coupon: { ...bundle, ...patch } }).valid).toBe(false);
    }
    expect(quoteManualCoupon({ ...base, referrerUid: "another-user" }).valid).toBe(false);
  });
  it("rejects inactive or expired codes and supports normal public percentages", () => {
    expect(quoteManualCoupon({ ...base, coupon: { ...bundle, active: false } }).valid).toBe(false);
    expect(quoteManualCoupon({ ...base, coupon: { ...bundle, expiresAt: base.now - 1 } }).valid).toBe(false);
    const percent = couponFromData("PUBLIC10", { type: "percent", value: 10, active: true });
    expect(quoteManualCoupon({ ...base, coupon: percent })).toEqual({ valid: true, discountCents: 435 });
  });
});
