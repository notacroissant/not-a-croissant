import { describe, expect, it } from "vitest";
import { couponFailureCopy, couponPreparationCopy, couponRequiredDeliveryDate } from "../couponFeedback";

const base = {
  code: "THANKSNOT35", locale: "en" as const, date: "2026-11-26",
  fulfillment: "delivery" as const, fallback: "Invalid coupon",
};

describe("actionable coupon feedback", () => {
  it("requires November 26 for Thanksgiving but not other codes", () => {
    expect(couponRequiredDeliveryDate(" thanksnot35 ")).toBe("2026-11-26");
    expect(couponRequiredDeliveryDate("WELCOME5")).toBeNull();
    expect(couponRequiredDeliveryDate("THANKSNOT350")).toBeNull();
  });
  it("guides an empty or incomplete Thanksgiving cart instead of saying invalid", () => {
    const reason = "El combo requiere exactamente 6 clásicas fresh y 6 rellenas surtidas (sin otros productos).";
    const message = couponFailureCopy({ ...base, lines: [{ productId: "cf", qty: 0.5 }], reason });
    expect(message).toContain("6 classics and 0 filled");
    expect(message).not.toContain("Invalid coupon");
  });
  it("explains excluded products without suggesting they qualify", () => {
    const reason = "El combo requiere exactamente 6 clásicas fresh y 6 rellenas surtidas (sin otros productos).";
    const message = couponFailureCopy({ ...base, locale: "es", lines: [{ productId: "cf", qty: 0.5 }, { productId: "cp", qty: 6 }], reason });
    expect(message).toContain("Quita los demás productos");
  });
  it("names the required delivery date in the language used at checkout", () => {
    const message = couponFailureCopy({ ...base, date: "2026-11-25", lines: [], reason: "Esta promoción es solo para entrega el 2026-11-26." });
    expect(message).toContain("November 26");
  });
  it("shows delivery guidance and preserves other coupon messages", () => {
    expect(couponFailureCopy({ ...base, fulfillment: "pickup", lines: [], reason: "Esta promoción es para delivery." })).toContain("delivery-only");
    expect(couponFailureCopy({ ...base, code: "WELCOME5", lines: [], reason: "Ese cupón venció." })).toContain("expired");
  });
  it("prepares a linked promo before an order has any items", () => {
    expect(couponPreparationCopy("THANKSNOT35", "es")).toContain("6 clásicas");
    expect(couponPreparationCopy("THANKSNOT35", "en")).toContain("November 26");
  });
});
