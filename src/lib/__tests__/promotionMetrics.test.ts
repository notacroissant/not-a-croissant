import { describe, expect, it } from "vitest";
import { promotionOrder, promotionSummary, promotionCsv, csvCell, filterPromotionOrders } from "../promotionMetrics";
import { discountFor, couponFromData } from "../coupon";
import type { Order, Coupon } from "../types";
const order = (v: Partial<Order> = {}) => ({ id: "order1", orderNum: "NAC-1", couponCode: "TEST10", totalCents: 3000, discountCents: 300, paymentStatus: "pending", paymentMethod: "zelle", createdAt: Date.parse("2026-10-11T12:00:00Z"), ...v } as Order);
const row = (v: Partial<Order> = {}, key: string | null = "person1") => promotionOrder(order(v), key);
describe("promotion reporting follows recorded payments", () => {
  it("does not turn a matching Zelle receipt into revenue or a paid redemption", () => {
    const a = row({ zelleProofAmountCents: 3000, zelleProofCheck: "coincide", zelleMarkedSentAt: 1 });
    expect(a.hasPayment).toBe(false); expect(a.netCents).toBe(0);
    expect(promotionSummary([a])).toMatchObject({ orders: 1, pending: 1, paid: 0, paidDiscountCents: 0, reservedDiscountCents: 300 });
  });
  it("uses the original recorded charge after an edit and subtracts refunds once", () => {
    const a = row({ paymentStatus: "paid", totalCents: 2000, chargedCents: 3000, refundedCents: 1000, tipCents: 200 });
    expect(a).toMatchObject({ grossCents: 3200, refundCents: 1000, netCents: 2200, hasPayment: true });
  });
  it("does not confuse an outstanding edited balance with money already collected", () => {
    expect(row({ paymentStatus: "paid", totalCents: 5000, chargedCents: 3000, balanceDueCents: 2000 })).toMatchObject({ grossCents: 3000, netCents: 3000, balanceDueCents: 2000 });
  });
  it("retains historical payments when cancelled or refunded", () => {
    const all = [row({ paymentStatus: "paid", cancelledAt: 5 }), row({ id: "refund", paymentStatus: "refunded", refundedCents: 3000 })];
    expect(promotionSummary(all)).toMatchObject({ paid: 2, cancelled: 1, refunded: 1, netCents: 3000, grossCents: 6000, uniquePaid: 1, paidRate: 100 });
  });
  it("does not assume that a legacy full refund also returned a separate tip", () => {
    expect(row({ paymentStatus: "refunded", tipCents: 100 })).toMatchObject({ grossCents: 3100, refundCents: 3000, netCents: 100 });
  });
  it("honors recorded zero amounts and flags inconsistent legacy values", () => {
    expect(row({ paymentStatus: "paid", chargedCents: 0 }).hasPayment).toBe(false);
    expect(row({ paymentStatus: "refunded", refundedCents: 0 })).toMatchObject({ refundCents: 0, netCents: 3000 });
    expect(row({ paymentStatus: "paid", refundedCents: 9999 })).toMatchObject({ refundCents: 3000, netCents: 0, review: true });
    expect(row({ totalCents: Number.NaN }).review).toBe(true);
    expect(row({ totalCents: 0, paymentStatus: "paid" }).hasPayment).toBe(false);
  });
  it("keeps pending/failed/cancelled discounts separate from paid discounts", () => {
    const t = promotionSummary([row(), row({ id: "fail", paymentStatus: "failed" }), row({ id: "cancel", cancelledAt: 1 })]);
    expect(t).toMatchObject({ paid: 0, pending: 1, failed: 1, cancelled: 1, reservedDiscountCents: 600, netCents: 0 });
  });
  it("reports missing identities separately, not as a fictitious single purchaser", () => {
    const t = promotionSummary([row({ paymentStatus: "paid" }, null), row({ id: "2", paymentStatus: "paid" }, null)]);
    expect(t).toMatchObject({ paid: 2, uniquePaid: 0, unidentifiedPaid: 2, averageCents: 3000 });
  });
  it("filters by New York order-creation date, not UTC or payment date", () => {
    const a = row({ createdAt: Date.parse("2026-10-12T03:59:59Z"), paidAt: Date.parse("2026-10-13T10:00:00Z") });
    const b = row({ id: "2", createdAt: Date.parse("2026-10-12T04:00:00Z") });
    expect(filterPromotionOrders([a, b], "2026-10-11", "2026-10-11")).toEqual([a]);
    expect(filterPromotionOrders([a, b], "2026-10-12", "2026-10-11")).toEqual([]);
    expect(filterPromotionOrders([row({ createdAt: 0 })], "", "")).toHaveLength(1);
    expect(filterPromotionOrders([row({ createdAt: 0 })], "2026-10-01", "")).toHaveLength(0);
  });
  it.each(["=CMD()", "+SUM(1,1)", "-1+1", "@TEST", "\t=cmd", "  =cmd", "\n=cmd"])("neutralizes spreadsheet formulas in %s", s => {
    expect(csvCell(s)).toMatch(/^"'/);
  });
  it("exports actual order financials, not a current coupon's altered value", () => {
    const csv = promotionCsv([row({ paymentStatus: "paid", discountCents: 300 })], [{ code: "TEST10", value: 90, partner: '=CMD("x")' } as Coupon], true);
    expect(csv).toContain('"3"'); expect(csv).toContain("'=CMD"); expect(csv).not.toContain('"90"');
    expect(promotionCsv([], [])).toContain("Neto cobrado USD");
  });
});
describe("percentage promotion caps", () => {
  it("applies the optional cap only to percentage discounts", () => {
    const c = couponFromData("CAP", { type: "percent", value: 50, maxDiscountCents: 500 });
    expect(discountFor(c, 3000, 1000)).toBe(500);
    expect(discountFor(c, 800, 1000)).toBe(400);
    expect(discountFor({ ...c, type: "shipping" }, 3000, 1000)).toBe(1000);
    expect(discountFor({ ...c, type: "fixed", value: 1000 }, 3000, 1000)).toBe(1000);
    expect(discountFor(couponFromData("OLD", { type: "percent", value: 10 }), 3000, 1000)).toBe(300);
  });
});
