import { describe, expect, it } from "vitest";
import { fourWeeklyDates, prepaidAmountError } from "../prepaidPlan";
import { projectOrder } from "../accountingSources";
import { defaultLedgerConfig } from "../accounting";
import { zelleNeedsReview } from "../zelleReview";
import type { Order } from "../types";

describe("four prepaid deliveries", () => {
  it.each([1, 2, 5, 12, 52])("supports %s selected weeks and exact payment", count => {
    const dates = fourWeeklyDates("2026-10-25", count);
    expect(dates).toHaveLength(count);
    expect(dates[0]).toBe("2026-10-25");
    expect(prepaidAmountError(3000 * count, 3000, count)).toBeNull();
    expect(prepaidAmountError(3000 * count + 1, 3000, count)).toBeTruthy();
  });
  it.each([0, -1, 1.5, 53, NaN, Infinity])("rejects invalid week count %s", count => {
    expect(() => fourWeeklyDates("2026-10-25", count)).toThrow();
    expect(prepaidAmountError(12000, 3000, count)).toBeTruthy();
  });
  it("does not add a fifth delivery in a five-week month", () => {
    expect(fourWeeklyDates("2026-10-03")).toEqual(["2026-10-03", "2026-10-10", "2026-10-17", "2026-10-24"]);
  });
  it.each([
    ["2026-10-25", ["2026-10-25", "2026-11-01", "2026-11-08", "2026-11-15"]],
    ["2026-03-01", ["2026-03-01", "2026-03-08", "2026-03-15", "2026-03-22"]],
    ["2026-12-20", ["2026-12-20", "2026-12-27", "2027-01-03", "2027-01-10"]],
  ])("keeps calendar dates across DST and years (%s)", (first, expected) => expect(fourWeeklyDates(first as string)).toEqual(expected));
  it.each(["", "2026-02-30", "2026-13-01", "10/03/2026"])("rejects an invalid first date %s", date => expect(() => fourWeeklyDates(date)).toThrow());
  it("allocates exactly the total, including each delivery fee", () => {
    expect(prepaidAmountError(12000, 3000)).toBeNull();
    expect(prepaidAmountError(14800, 3700)).toBeNull();
  });
  it.each([3000, 11999, 12001, "12000", NaN, Infinity, 12000.5])("does not silently tip or settle an incompatible payment %s", amount => expect(prepaidAmountError(amount, 3000)).toBeTruthy());
  it("projects four $30 allocations as $120 income and zero tips", () => {
    const config = { ...defaultLedgerConfig(), startDate: "2026-01-01" };
    const entries = Array.from({ length: 4 }, (_, i) => projectOrder({ id: `test-${i}`, orderNum: `TEST-${i}`, customerName: "Fixture", paymentStatus: "paid", paymentMethod: "zelle", totalCents: 3000, chargedCents: 3000, tipCents: 0, paidAt: Date.parse("2026-10-18T14:00Z") } as Order, config));
    expect(entries.every(e => e.issues.length === 0 && e.entry)).toBe(true);
    expect(entries.flatMap(e => e.entry!.lines).filter(l => l.accountId === config.bankAccount).reduce((n, l) => n + l.debit, 0)).toBe(12000);
    expect(entries.flatMap(e => e.entry!.lines).some(l => l.accountId === "tips")).toBe(false);
  });
  it("reviews a receipt smaller than the package even if it covers the first delivery", () => {
    expect(zelleNeedsReview({ zelleProofUrl: "fixture", zelleProofReviewVersion: 2, zelleProofAmountCents: 10000, totalCents: 3000, prepaidPlan: { paidTotalCents: 12000 } } as Order)).toBe(true);
  });
});
