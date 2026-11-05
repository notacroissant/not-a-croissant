import { describe, expect, it } from "vitest";
import { checkCoupon, promotionDiscount } from "../coupon";
import { THANKSGIVING, thanksgivingCoupon, thanksgivingDiscount, thanksgivingOpen, thanksgivingOrderError } from "../thanksgiving";
import type { OrderItem } from "../types";

function lines(cf: number, dl: number): OrderItem[] {
  return [
    { productId: "cf", name: "Clásicas", emoji: "", unit: "dozen", qty: cf, unitPriceCents: 3000, lineTotalCents: cf * 3000 },
    { productId: "dl", name: "Dulce de leche", emoji: "", unit: "unit", qty: dl, unitPriceCents: 475, lineTotalCents: Math.floor(dl / 12) * 5000 + dl % 12 * 475 },
  ];
}
const now = Date.parse("2026-11-10T12:00:00-05:00");

describe("temporary Thanksgiving campaign", () => {
  it("starts and ends at exact New York boundaries", () => {
    expect(thanksgivingOpen(THANKSGIVING.startsAt - 1)).toBe(false);
    expect(thanksgivingOpen(THANKSGIVING.startsAt)).toBe(true);
    expect(thanksgivingOpen(THANKSGIVING.endsAt - 1)).toBe(true);
    expect(thanksgivingOpen(THANKSGIVING.endsAt)).toBe(false);
  });
  it("prices one complete box at $35", () => {
    expect(thanksgivingDiscount(lines(0.5, 6))).toBe(850);
  });
  it("handles ordinary dozen pricing without stacking an $8.50 discount per box", () => {
    for (let boxes = 1; boxes <= 40; boxes++) {
      const items = lines(boxes / 2, boxes * 6);
      const regular = items.reduce((sum, i) => sum + i.lineTotalCents, 0);
      expect(regular - thanksgivingDiscount(items)).toBe(boxes * 3500);
    }
  });
  it("leaves extras at their normal prices and never discounts shipping", () => {
    expect(thanksgivingDiscount(lines(0.5, 7))).toBe(850);
    expect(thanksgivingDiscount(lines(1.5, 13))).toBe(1000);
    const items = [...lines(0.5, 6), { ...lines(0.5, 6)[1], productId: "jq", qty: 1, lineTotalCents: 475 }];
    expect(promotionDiscount(thanksgivingCoupon(now), items, 1500)).toBe(850);
  });
  it("requires the actual eligible paid pieces", () => {
    expect(thanksgivingDiscount(lines(0, 6))).toBe(0);
    expect(thanksgivingDiscount(lines(0.5, 5))).toBe(0);
    expect(thanksgivingDiscount(lines(0.25, 6))).toBe(0);
    expect(thanksgivingDiscount(lines(0.5, 6).map(i => ({ ...i, promotionGift: true })))).toBe(0);
    expect(thanksgivingDiscount([...lines(0.5, 6), lines(0.5, 6)[0]])).toBe(0);
  });
  it("fails closed after a catalog or price change", () => {
    const items = lines(0.5, 6);
    items[1].lineTotalCents = 10000;
    expect(thanksgivingDiscount(items)).toBe(0);
    expect(promotionDiscount({ ...thanksgivingCoupon(now), value: 1000 }, lines(0.5, 6), 0)).toBe(0);
  });
  it("respects pause, quota, expiration and guest eligibility", () => {
    const c = thanksgivingCoupon(now);
    expect(checkCoupon(c, 4350, now, "delivery").ok).toBe(true);
    expect(c.requireAccount).toBe(false);
    expect(checkCoupon({ ...c, active: false }, 4350, now, "delivery").ok).toBe(false);
    expect(checkCoupon({ ...c, usageLimit: 1, usedCount: 1 }, 4350, now, "delivery").ok).toBe(false);
    expect(checkCoupon({ ...c, expiresAt: now + 10000000000 }, 4350, THANKSGIVING.endsAt, "delivery").ok).toBe(false);
  });
  it("keeps other coupons unchanged", () => {
    const c = { ...thanksgivingCoupon(now), code: "NORMAL", discountProductIds: [], value: 500 };
    expect(promotionDiscount(c, lines(0.5, 6), 500)).toBe(500);
  });
  it("enforces the delivery day without interfering with ordinary orders", () => {
    const body = { couponCode: THANKSGIVING.code, pickupDate: THANKSGIVING.date, fulfillment: "delivery" };
    expect(thanksgivingOrderError(body)).toBeNull();
    expect(thanksgivingOrderError({ ...body, fulfillment: "pickup" })).not.toBeNull();
    expect(thanksgivingOrderError({ ...body, pickupDate: "2026-11-27" })).not.toBeNull();
    expect(thanksgivingOrderError({ ...body, couponCode: "NORMAL", pickupDate: "2026-11-27" })).toBeNull();
    expect(thanksgivingOrderError(null)).toBeNull();
  });
});
