import { describe, it, expect } from "vitest";
import { promotionConfig, promotionNeedsAccount, normalizeCode, checkCoupon, discountFor, couponFromData, couponDateBoundary, couponDate, couponStatus, validCouponCode } from "../coupon";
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


describe("coupon scheduling and input safety", () => {
  it("rejects paths and accepts ordinary partner codes", () => {
    expect(validCouponCode("PARTNER-5")).toBe(true);
    expect(validCouponCode("ABC/DEF")).toBe(false);
    expect(validCouponCode("A".repeat(41))).toBe(false);
  });
  it("starts exactly on time and expires at the boundary", () => {
    const c = mk({ startsAt: 100, expiresAt: 200 });
    expect(checkCoupon(c, 5000, 99).ok).toBe(false);
    expect(checkCoupon(c, 5000, 100).ok).toBe(true);
    expect(checkCoupon(c, 5000, 200).ok).toBe(false);
    expect(couponStatus(c, 99)).toBe("Programado");
    expect(couponStatus(c, 200)).toBe("Vencido");
  });
  it("uses New York dates in winter, summer and daylight saving transitions", () => {
    expect(new Date(couponDateBoundary("2026-01-10")!).toISOString()).toBe("2026-01-10T05:00:00.000Z");
    expect(new Date(couponDateBoundary("2026-07-10", true)!).toISOString()).toBe("2026-07-11T03:59:59.999Z");
    expect(new Date(couponDateBoundary("2026-03-08")!).toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(new Date(couponDateBoundary("2026-03-08", true)!).toISOString()).toBe("2026-03-09T03:59:59.999Z");
    expect(couponDate(couponDateBoundary("2026-11-01", true))).toBe("2026-11-01");
    expect(couponDateBoundary("2026-02-30")).toBeNaN();
  });
});

it("preserves account policy on old-editor updates and validates the owner setting", () => {
  expect(promotionConfig({})).not.toHaveProperty("requireAccount");
  expect(promotionConfig({ requireAccount: true })).toMatchObject({ requireAccount: true });
  expect(promotionConfig({ requireAccount: false })).toMatchObject({ requireAccount: false });
  expect(() => promotionConfig({ requireAccount: "false" })).toThrow();
  expect(couponFromData("OLD", {}).requireAccount).toBe(false);
  expect(promotionNeedsAccount(mk({ requireAccount: true }))).toBe(true);
});
