import { describe, expect, it } from "vitest";
import { couponFromData, promotionConfig } from "../coupon";

const bundle = {
  priceCents: 3500,
  deliveryDate: "2026-11-26",
  classicProductId: "cf",
  filledProductIds: ["dl", "jq"],
};
const data = { type: "fixed", value: 100, active: true, bundle };

describe("fixed-price bundle configuration", () => {
  it("accepts a real service date and preserves the complete bundle", () => {
    expect(promotionConfig({ bundle }).bundle).toEqual(bundle);
    expect(couponFromData("THANKSNOT35", data).bundle).toEqual(bundle);
  });

  it("rejects impossible calendar dates instead of normalizing them", () => {
    for (const deliveryDate of ["2026-02-30", "2026-11-31", "2026-2-3", "", "bad-date"]) {
      expect(() => promotionConfig({ bundle: { ...bundle, deliveryDate } })).toThrow();
    }
  });

  it("rejects repeated fillings and overlapping classic/filled products", () => {
    for (const filledProductIds of [[], ["dl", "dl"], ["cf"], ["bad/id"]]) {
      expect(() => promotionConfig({ bundle: { ...bundle, filledProductIds } })).toThrow();
    }
  });

  it("requires a positive integer price within the configured limit", () => {
    for (const priceCents of [0, -1, 3500.5, 100001, NaN, Infinity]) {
      expect(() => promotionConfig({ bundle: { ...bundle, priceCents } })).toThrow();
    }
  });

  it("disables malformed persisted bundles rather than granting a normal discount", () => {
    const malformed = couponFromData("BROKEN", { ...data, bundle: { ...bundle, deliveryDate: "invalid" } });
    expect(malformed.active).toBe(false);
    expect(malformed).not.toHaveProperty("bundle");
  });

  it("does not introduce undefined snapshot fields for ordinary coupons", () => {
    const normal = couponFromData("LEGACY5", { type: "fixed", value: 500 });
    expect(normal.active).toBe(true);
    expect(normal).not.toHaveProperty("bundle");
    expect(Object.values(normal).includes(undefined)).toBe(false);
  });

  it("retains bundle settings when the campaign is paused", () => {
    const paused = couponFromData("THANKSNOT35", { ...data, active: false });
    expect(paused.active).toBe(false);
    expect(paused.bundle).toEqual(bundle);
  });

  it("accepts explicit bundle removal without emitting undefined", () => {
    expect(promotionConfig({ bundle: null })).toEqual({});
    expect(couponFromData("NORMAL", { ...data, bundle: null }).active).toBe(true);
  });
});
