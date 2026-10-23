import { expect, it } from "vitest";
import type { Order } from "../types";
import { adminOrderCalendarDate, adminOrderDateError, DEFAULT_ORDER_DATE_FILTER, matchesAdminOrderDate, type AdminOrderDateFilter } from "../adminOrderDateFilter";

const order = (patch: Partial<Order> = {}) => ({ confirmedDate: null, pickupDate: null, createdAt: 0, ...patch }) as Order;
const filter = (patch: Partial<AdminOrderDateFilter> = {}): AdminOrderDateFilter => ({ ...DEFAULT_ORDER_DATE_FILTER, period: "day", from: "2026-10-23", ...patch });

it("uses the confirmed service date before the requested date, without shifting calendar days", () => {
  const rescheduled = order({ confirmedDate: "2026-10-24", pickupDate: "2026-10-23" });
  expect(matchesAdminOrderDate(rescheduled, filter(), "2026-10-23")).toBe(false);
  expect(matchesAdminOrderDate(rescheduled, filter({ from: "2026-10-24" }), "2026-10-23")).toBe(true);
  expect(adminOrderCalendarDate(order({ pickupDate: "2026-10-23" }), "delivery")).toBe("2026-10-23");
});

it("filters received timestamps by New York midnight, including both fall DST hours", () => {
  const received = filter({ field: "created" });
  expect(matchesAdminOrderDate(order({ createdAt: Date.parse("2026-10-23T03:59:59Z") }), received, "2026-10-23")).toBe(false);
  expect(matchesAdminOrderDate(order({ createdAt: Date.parse("2026-10-23T04:00:00Z") }), received, "2026-10-23")).toBe(true);
  expect(matchesAdminOrderDate(order({ createdAt: Date.parse("2026-10-24T03:59:59Z") }), received, "2026-10-23")).toBe(true);
  expect(matchesAdminOrderDate(order({ createdAt: Date.parse("2026-10-24T04:00:00Z") }), received, "2026-10-23")).toBe(false);
  for (const at of ["2026-11-01T05:30:00Z", "2026-11-01T06:30:00Z", "2026-11-02T04:59:59Z"]) {
    expect(matchesAdminOrderDate(order({ createdAt: Date.parse(at) }), filter({ field: "created", from: "2026-11-01" }), "2026-11-01")).toBe(true);
  }
});

it("includes both range endpoints and excludes missing dates without treating them as today", () => {
  const range = filter({ period: "range", from: "2026-10-23", to: "2026-10-25" });
  for (const [date, expected] of [["2026-10-22", false], ["2026-10-23", true], ["2026-10-25", true], ["2026-10-26", false]] as const) {
    expect(matchesAdminOrderDate(order({ confirmedDate: date }), range, "2026-10-23")).toBe(expected);
  }
  expect(matchesAdminOrderDate(order(), range, "2026-10-23")).toBe(false);
});

it("counts seven calendar dates across DST and advances tomorrow across year boundaries", () => {
  const week = filter({ period: "week" });
  expect(matchesAdminOrderDate(order({ pickupDate: "2026-11-01" }), week, "2026-11-01")).toBe(true);
  expect(matchesAdminOrderDate(order({ pickupDate: "2026-11-07" }), week, "2026-11-01")).toBe(true);
  expect(matchesAdminOrderDate(order({ pickupDate: "2026-11-08" }), week, "2026-11-01")).toBe(false);
  expect(matchesAdminOrderDate(order({ pickupDate: "2027-01-01" }), filter({ period: "tomorrow" }), "2026-12-31")).toBe(true);
});

it("distinguishes a missing service date from an unconfirmed requested date", () => {
  const undated = filter({ period: "undated" });
  expect(matchesAdminOrderDate(order(), undated, "2026-10-23")).toBe(true);
  expect(matchesAdminOrderDate(order({ pickupDate: "2026-10-23" }), undated, "2026-10-23")).toBe(false);
  expect(matchesAdminOrderDate(order({ confirmedDate: "2026-02-30" }), undated, "2026-10-23")).toBe(true);
  expect(matchesAdminOrderDate(order(), DEFAULT_ORDER_DATE_FILTER, "2026-10-23")).toBe(true);
  expect(matchesAdminOrderDate(order(), filter({ field: "created", period: "today" }), "2026-10-23")).toBe(false);
});

it("rejects incomplete, impossible and reversed ranges instead of silently broadening them", () => {
  for (const dateFilter of [filter({ from: "" }), filter({ from: "2026-02-30" }), filter({ period: "range", to: "" }), filter({ period: "range", to: "2026-10-22" })]) {
    expect(adminOrderDateError(dateFilter)).toBeTruthy();
    expect(matchesAdminOrderDate(order({ pickupDate: "2026-10-23" }), dateFilter, "2026-10-23")).toBe(false);
  }
});
