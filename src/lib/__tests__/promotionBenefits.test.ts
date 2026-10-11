import { describe, expect, it } from "vitest";
import { CATALOG_BY_ID, applyProductOverride } from "../catalog";
import { checkCoupon, couponFromData, promotionConfig, promotionDiscount, promotionGiftItems } from "../coupon";
import { describeItems, fmtQtyUnit } from "../format";
import { physicalUnits } from "../kitchen";
import { recalcOrder } from "../orderEdit";
import type { OrderItem } from "../types";

const paid: OrderItem[] = [{ productId: "cf", name: "Clásicas fresh", emoji: "", unit: "dozen", qty: 1, unitPriceCents: 3000, lineTotalCents: 3000 },
  { productId: "dl", name: "Dulce de leche", emoji: "", unit: "unit", qty: 1, unitPriceCents: 475, lineTotalCents: 475 }];
const promo = (extra = {}) => couponFromData("FIRST5", { type: "fixed", value: 500, gifts: [{ productId: "cf", units: 1 }], ...extra });

describe("combined promotion benefits", () => {
  it("gives $5 off the paid dozen and adds one actual classic without repricing the dozen", () => {
    const c = promo();
    const gifts = promotionGiftItems(c, CATALOG_BY_ID);
    expect(promotionDiscount(c, paid.slice(0, 1), 0)).toBe(500);
    expect(gifts[0]).toMatchObject({ qty: 1 / 12, giftUnits: 1, unitPriceCents: 0, lineTotalCents: 0, promotionGift: true });
    expect([...paid.slice(0, 1), ...gifts].reduce((n, l) => n + (physicalUnits(l) ?? 0), 0)).toBe(13);
    expect(fmtQtyUnit(gifts[0].unit, gifts[0].qty)).toBe("1 u");
    expect(describeItems(gifts)).toContain("1× clásicas fresh (regalo)");
  });
  it("caps targeted product savings without eating the free delivery benefit", () => {
    expect(promotionDiscount(promo({ discountProductIds: ["dl"], maxDiscountCents: 300, freeShipping: true }), paid, 1000)).toBe(1300);
    expect(promotionDiscount(promo({ type: "percent", value: 50, maxDiscountCents: 600, freeShipping: true }), paid, 1000)).toBe(1600);
  });
  it("supports gift-only offers and enforces the paid-cart minimum and fulfillment", () => {
    const c = promo({ type: "none", value: 0, minCents: 3000, fulfillment: "pickup" });
    expect(promotionDiscount(c, paid, 0)).toBe(0);
    expect(promotionGiftItems(c, CATALOG_BY_ID)).toHaveLength(1);
    expect(checkCoupon(c, 2900, 1, "pickup").ok).toBe(false);
    expect(checkCoupon(c, 3000, 1, "delivery").ok).toBe(false);
    expect(checkCoupon(c, 3000, 1, "pickup").ok).toBe(true);
  });
  it("preserves zero-priced gifts and their inventory when paid products are edited", () => {
    const gifts = promotionGiftItems(promo(), CATALOG_BY_ID);
    const order = { paymentStatus: "pending" as const, fulfillment: "pickup" as const, deliveryFeeCents: 0, cardFeeCents: 0, items: [...paid.slice(0, 1), ...gifts] };
    const next = recalcOrder(order, CATALOG_BY_ID, [{ productId: "cf", qty: 2 }], { mode: "fixed", value: 500, reason: "FIRST5" });
    expect(next.items.filter(i => i.promotionGift)).toEqual(gifts);
    expect(next.itemsCents).toBe(6000);
    expect(next.totalCents).toBe(5500);
    expect(next.stockDelta.cf).toBeCloseTo(1);
  });
  it("retains single-piece inventory fractions for dozen-priced products", () => {
    expect(applyProductOverride(CATALOG_BY_ID.cf, { stock: 11 / 12 }).stock).toBe(11 / 12);
  });
  it("rejects invented, duplicate, fractional or excessive gift settings", () => {
    for (const gifts of [[{ productId: "cf", units: -1 }], [{ productId: "cf", units: 0.5 }], [{ productId: "cf", units: 121 }], [{ productId: "cf", units: 1 }, { productId: "cf", units: 1 }]]) expect(() => promotionConfig({ gifts })).toThrow();
    expect(() => promotionGiftItems(promo({ gifts: [{ productId: "invented", units: 1 }] }), CATALOG_BY_ID)).toThrow();
    expect(() => promotionConfig({ perCustomerLimit: -1 })).toThrow();
  });
});
