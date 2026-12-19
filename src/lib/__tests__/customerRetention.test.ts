import { describe, expect, it } from "vitest";
import { adminCustomers } from "../adminCustomers";
import { repeatSummary, type Segment } from "../customerRetention";
import type { Order } from "../types";

const today = "2026-05-30";
const order = (id: string, days: number, patch: Partial<Order> = {}) => ({
  id, userId: "manual", orderNum: id, customerName: "Ana", customerEmail: "ana@example.test",
  totalCents: 2000, createdAt: 100, paymentStatus: "paid", paidAt: Date.parse(today + "T15:00Z") - days * 86400000,
  ...patch,
} as Order);
const report = (orders: Order[], segment: Segment = "all") => repeatSummary(adminCustomers(orders, {}), segment, today);

describe("customer repurchase", () => {
  it("counts only collected sales once and uses net receipts including tips and partial refunds", () => {
    const first = order("first", 50, { chargedCents: 3000, tipCents: 100, refundedCents: 500 });
    const stats = report([first, first, order("again", 20), order("no", 1, { paymentStatus: "pending" }),
      order("cancel", 2, { cancelledAt: 200 }), order("returned", 4, { paymentStatus: "refunded" }),
      order("zero", 5, { refundedCents: 2000 }), order("test", 6, { adminNote: "Pedido de prueba" }),
      order("other", 9, { customerEmail: "b@example.test" })]);
    expect(stats).toMatchObject({ count: 3, rate: 0.5, repeat: 1, interval: 30, ticket: 2200 });
    expect(stats.rows.find(r => r.count === 2)).toMatchObject({ net: 4600, days: 20, interval: 30, ticket: 2300 });
  });
  it("splits by the tariff of the order, not the contact's label", () => {
    const mixed = [order("a", 5), order("b", 3, { wholesale: true, totalCents: 10000 })];
    expect(report(mixed)).toMatchObject({ count: 2, rate: 1 });
    expect(report(mixed, "wholesale")).toMatchObject({ count: 1, ticket: 10000, rate: 0 });
    expect(report(mixed, "retail")).toMatchObject({ count: 1, ticket: 2000, rate: 0 });
  });
  it("counts prepaid deliveries as a single purchase with the sum of their allocations", () => {
    const plan = { id: "plan", deliveryNumber: 1, deliveryCount: 2, paidTotalCents: 4000, allocatedCents: 2000,
      paidAt: Date.parse("2026-05-01T16:00Z"), deliveries: [] };
    const stats = report([order("a", 29, { prepaidPlan: plan }), order("b", 22, { prepaidPlan: { ...plan, deliveryNumber: 2 } })]);
    expect(stats).toMatchObject({ count: 1, rate: 0, ticket: 4000, interval: null });
    expect(stats.rows[0].days).toBe(29);
  });
  it.each([[0, "0–29"], [29, "0–29"], [30, "30–59"], [59, "30–59"], [60, "60–89"], [89, "60–89"], [90, "90+"] ] as const)(
    "assigns %i days to a single inactivity group", (days, band) => expect(report([order("a", days)]).rows[0].band).toBe(band));
  it("does not infer a last purchase or cadence from incomplete dates", () => {
    for (const paidAt of [undefined, 0, Date.parse("2027-01-01")]) {
      const stats = report([order("a", 99), order("b", 20, { paidAt })]);
      expect(stats).toMatchObject({ rate: 1, interval: null });
      expect(stats.rows[0]).toMatchObject({ band: "Sin fecha", last: null, days: null, span: null });
    }
  });
  it("uses New York calendar days across midnight and the daylight saving transition", () => {
    const stats = report([order("a", 0, { paidAt: Date.parse("2026-03-08T04:55Z") }), order("b", 0, { paidAt: Date.parse("2026-03-09T04:05Z") })]);
    expect(stats.interval).toBe(2);
  });
  it("does not invent shoppers from names alone, deleted accounts or empty data", () => {
    const guest = order("a", 0, { customerEmail: "" });
    const rows = adminCustomers([order("b", 0)], {});
    expect(repeatSummary(rows.map(c => ({ ...c, deletedAt: 100 })), "all", today).rows).toEqual([]);
    expect(report([guest, { ...guest, id: "c" }])).toMatchObject({ rate: null, rows: [], ticket: null });
  });
});
