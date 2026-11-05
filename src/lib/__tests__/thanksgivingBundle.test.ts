import { describe, expect, it } from "vitest";
import { bundleCount, checkBundle, couponFromData, promotionDiscount } from "../coupon";
import type { Coupon, OrderItem } from "../types";

const bundle = couponFromData("THANKSNOT35", {
  type: "fixed", value: 1, active: true, bundle: {
    priceCents: 3500, deliveryDate: "2026-11-26", classicProductId: "cf", filledProductIds: ["dl", "jq"],
  },
  createdAt: 1,
});
const item = (productId: string, qty: number, unit: "dozen" | "unit", price: number): OrderItem => ({
  productId, qty, unit, name: productId, emoji: "", unitPriceCents: price, lineTotalCents: price,
});
const validItems = [item("cf", 0.5, "dozen", 1500), item("dl", 3, "unit", 1425), item("jq", 3, "unit", 1425)];

describe("Thanksgiving fixed-price bundle", () => {
  it("accepts six classics and six assorted filled on November 26", () => {
    expect(checkBundle(bundle, validItems, "2026-11-26").ok).toBe(true);
    expect(promotionDiscount(bundle, validItems, 1200)).toBe(850);
  });
  it("allows two full 6+6 combos for $70 plus delivery", () => {
    const double = [item("cf", 1, "dozen", 3000), item("dl", 12, "unit", 5000)];
    expect(bundleCount(bundle, double)).toBe(2);
    expect(checkBundle(bundle, double, "2026-11-26").ok).toBe(true);
    expect(promotionDiscount(bundle, double, 1000)).toBe(1000);
    expect(8000 + 1000 - promotionDiscount(bundle, double, 1000)).toBe(8000);
    expect(promotionDiscount(bundle, double, 0)).toBe(1000);
  });
  it("supports three combos of 18+18, including mixed fillings", () => {
    const triple = [item("cf", 1.5, "dozen", 4500), item("dl", 12, "unit", 5000), item("jq", 6, "unit", 2850)];
    expect(bundleCount(bundle, triple)).toBe(3);
    expect(checkBundle(bundle, triple, "2026-11-26").ok).toBe(true);
    expect(promotionDiscount(bundle, triple, 1000)).toBe(1850);
  });
  it("does not award a discount on incomplete or unbalanced bundles", () => {
    const tooFew = [item("cf", 1, "dozen", 3000), item("dl", 6, "unit", 2850)];
    const over = [item("cf", 1.5, "dozen", 4500), item("dl", 12, "unit", 5000)];
    for (const lines of [tooFew, over]) {
      expect(bundleCount(bundle, lines)).toBe(0);
      expect(checkBundle(bundle, lines, "2026-11-26").ok).toBe(false);
      expect(promotionDiscount(bundle, lines, 1000)).toBe(0);
    }
  });
  it("never discounts the delivery fee", () => {
    expect(promotionDiscount(bundle, validItems, 0)).toBe(promotionDiscount(bundle, validItems, 2000));
  });
  it("rejects a different delivery date", () => {
    expect(checkBundle(bundle, validItems, "2026-11-25").ok).toBe(false);
  });
  it("rejects wrong quantities, extra products and excluded fillings", () => {
    expect(checkBundle(bundle, validItems.slice(0, 2), "2026-11-26").ok).toBe(false);
    expect(checkBundle(bundle, [...validItems, item("cp", 1, "unit", 475)], "2026-11-26").ok).toBe(false);
    expect(checkBundle(bundle, [...validItems, item("cz", 1, "dozen", 3000)], "2026-11-26").ok).toBe(false);
    expect(checkBundle(bundle, [item("cf", 1, "dozen", 3000), ...validItems.slice(1)], "2026-11-26").ok).toBe(false);
  });
  it("rejects baskets below the bundle's fixed price", () => {
    const cheap = [item("cf", .5, "dozen", 1000), item("dl", 6, "unit", 2000)];
    expect(checkBundle(bundle, cheap, "2026-11-26").ok).toBe(false);
  });
  it("does not affect existing coupons without a bundle", () => {
    expect(checkBundle({ ...bundle, bundle: undefined } as Coupon, validItems, null).ok).toBe(true);
  });
});
