import { describe, it, expect } from "vitest";
import { normalizeCode, checkCoupon, discountFor, couponFromData } from "../coupon";
import type { Coupon } from "../types";

function mk(o: Partial<Coupon>): Coupon {
  return {
    code: "TEST",
    type: "percent",
    value: 10,
    active: true,
    minCents: 0,
    expiresAt: null,
    usageLimit: 0,
    usedCount: 0,
    createdAt: 0,
    ...o,
  };
}

describe("normalizeCode", () => {
  it("uppercases and strips spaces", () => {
    expect(normalizeCode(" nac 10 ")).toBe("NAC10");
    expect(normalizeCode(null)).toBe("");
  });
});

describe("checkCoupon", () => {
  const now = 1_000_000;
  it("accepts a valid coupon", () => {
    expect(checkCoupon(mk({}), 5000, now).ok).toBe(true);
  });
  it("rejects an inactive coupon", () => {
    expect(checkCoupon(mk({ active: false }), 5000, now).ok).toBe(false);
  });
  it("rejects an expired coupon", () => {
    expect(checkCoupon(mk({ expiresAt: now - 1 }), 5000, now).ok).toBe(false);
  });
  it("rejects when below the minimum", () => {
    expect(checkCoupon(mk({ minCents: 6000 }), 5000, now).ok).toBe(false);
  });
  it("rejects when usage limit is reached", () => {
    expect(checkCoupon(mk({ usageLimit: 2, usedCount: 2 }), 5000, now).ok).toBe(false);
  });
});

describe("discountFor", () => {
  it("percent applies to items only, not shipping", () => {
    expect(discountFor(mk({ type: "percent", value: 10 }), 5000, 1000)).toBe(500);
  });
  it("fixed is capped at the items subtotal", () => {
    expect(discountFor(mk({ type: "fixed", value: 9000 }), 5000, 1000)).toBe(5000);
  });
  it("shipping covers the delivery fee", () => {
    expect(discountFor(mk({ type: "shipping", value: 0 }), 5000, 1000)).toBe(1000);
  });
  it("never exceeds items + fee", () => {
    expect(discountFor(mk({ type: "fixed", value: 999999 }), 5000, 1000)).toBeLessThanOrEqual(6000);
  });
});

describe("couponFromData", () => {
  it("defaults missing fields safely", () => {
    const c = couponFromData("ABC", {});
    expect(c.code).toBe("ABC");
    expect(c.type).toBe("percent");
    expect(c.active).toBe(true);
    expect(c.usedCount).toBe(0);
  });
});
