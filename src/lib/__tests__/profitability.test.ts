import { describe, expect, it } from "vitest";
import { DEFAULT_ACCOUNTS, defaultLedgerConfig, signedLine, type AccountingData, type LedgerEntry } from "../accounting";
import { estimateMargins, monthRange, monthlyResult, outstandingOrders, salesMix } from "../profitability";
import type { Order } from "../types";

const range = monthRange("2026-03", "2026-03-17");
const entry = (id: string, date: string, lines: [string, number][]) => ({
  id, date, lines: lines.map(([account, n]) => signedLine(account, n)),
}) as LedgerEntry;
const payment = entry("sale", "2026-03-01", [["stripe", 9700], ["fees", 300], ["sales", -10000]]);
const ledger: AccountingData = {
  config: { ...defaultLedgerConfig(), startDate: "2025-01-01", lastSyncAt: Date.parse("2026-03-17T18:00Z") },
  accounts: DEFAULT_ACCOUNTS, complete: true, issues: [], bills: [], statements: [], receivables: [],
  entries: [
    payment, payment, entry("expense", "2026-03-17", [["ingredients", 1200], ["cash", -1200]]),
    entry("reverse", "2026-03-17", [["ingredients", -200], ["cash", 200]]),
    entry("refund", "2026-03-03", [["returns", 500], ["cash", -500]]),
    entry("transfer", "2026-03-02", [["cash", 1000], ["bank", -1000]]),
    entry("prior", "2026-02-17", [["cash", 5000], ["sales", -5000]]),
    entry("outside", "2026-02-18", [["cash", 3000], ["sales", -3000]]),
  ],
};
describe("monthly book result", () => {
  it("distinguishes no import, an incomplete month, and a completed month without activity", () => {
    const report = (lastSyncAt: number) => monthlyResult({ ...ledger, entries: [], config: { ...ledger.config, lastSyncAt } }, range);
    expect(report(0).current.reasons.join(" ")).toContain("Falta importar");
    const beforeMidnight = report(Date.parse("2026-03-17T03:59:00Z"));
    expect(beforeMidnight.current.partial).toBe(true);
    expect(beforeMidnight.previous.partial).toBe(false);
    expect(report(Date.parse("2026-03-17T04:00:00Z")).current).toMatchObject({ partial: false, activity: false, result: null });
  });
  it("compares elapsed days, completed months and year boundaries", () => {
    expect(range.previousTo).toBe("2026-02-17");
    expect(monthRange("2024-03", "2024-03-31").previousTo).toBe("2024-02-29");
    expect(monthRange("2026-01", "2026-04-17")).toMatchObject({ to: "2026-01-31", previousFrom: "2025-12-01", previousTo: "2025-12-31" });
  });
  it("counts each entry once and nets refunds, fees and adjustments without transfers", () => {
    const report = monthlyResult(ledger, range);
    expect(report.current).toMatchObject({ income: 9500, expenses: 1300, result: 8200 });
    expect(report.previous.result).toBe(5000);
    expect(report.current.categories.map(row => row.movement)).toEqual([1000, 300]);
  });
  it("suppresses totals for missing, incomplete, unbalanced or blocked records", () => {
    for (const patch of [{ entries: [] }, { complete: false }, { issues: [{ id: "1", message: "Review", blocking: true }] },
      { config: { ...ledger.config, lastSyncError: "failed" } }, { entries: [entry("bad", "2026-03-01", [["sales", -500]])] }]) {
      expect(monthlyResult({ ...ledger, ...patch }, range).current.result).toBeNull();
    }
    expect(monthlyResult({ ...ledger, config: { ...ledger.config, startDate: "2026-03-01" } }, range).previous.result).toBeNull();
  });
});

const order = (patch: Partial<Order> = {}) => ({
  id: "order", paidAt: Date.parse("2026-03-18T03:59:00Z"), fulfillment: "delivery", paymentStatus: "paid",
  paymentMethod: "card", totalCents: 2000, tipCents: 300, refundedCents: 100, stripeFeeCents: 100,
  discountCents: 200, deliveryFeeCents: 700, items: [
    { productId: "cf", unit: "dozen", qty: .5, name: "Clásica", lineTotalCents: 1500 },
    { productId: "dl", unit: "unit", qty: 1, giftUnits: 2, promotionGift: true, name: "Dulce", lineTotalCents: 0 },
  ], ...patch,
}) as Order;
const costs = new Map([["cf", 100], ["dl", 50]]);
const mix = salesMix([order()], range.from, range.to);
describe("simulated order contribution", () => {
  it("separates outstanding balances across all dates from collected sales", () => {
    const unpaid = [35200, 10200, 21600, 10200, 25200].map((totalCents, i) =>
      order({ id: String(i), totalCents, status: i < 2 ? 0 : 4, paymentStatus: "pending" }));
    const sample = [...unpaid, order({ paymentStatus: "refunded", balanceDueCents: 1200 }),
      order({ cancelledAt: 1, paymentStatus: "pending" }), order({ adminNote: "Pedido de prueba", paymentStatus: "pending" })];
    const due = outstandingOrders(sample);
    expect(due).toMatchObject({ deliveredCount: 3, deliveredTotal: 57000, total: 102400 });
    expect(due.rows).toHaveLength(5);
    expect(outstandingOrders([order({ balanceDueCents: 250 })]).total).toBe(250);
    expect(estimateMargins(salesMix(sample, range.from, range.to), costs, 0, 0, false).net).toBe(0);
  });
  it("uses the price actually charged per dozen for each saved tier, with a single material cost", () => {
    const sample = salesMix([2500, 3000].map((gross, i) => order({ wholesale: !i, totalCents: gross,
      items: [{ ...order().items[0], qty: 1, lineTotalCents: gross }] })), range.from, range.to);
    const [product] = estimateMargins(sample, costs, 0, 0, false).products;
    expect(product.tiers).toEqual([
      { name: "Mayorista", units: 12, gross: 2500, margin: 1300 },
      { name: "Particular", units: 12, gross: 3000, margin: 1800 },
    ]);
    expect(product.margin).toBe(3100);
    const [fractional] = estimateMargins(sample, new Map([["cf", 85.04]]), 0, 0, false).products;
    expect(fractional.tiers.reduce((n, tier) => n + tier.margin!, 0)).toBe(fractional.margin);
  });
  it("splits paid orders by saved price tier without counting them twice or billing delivery on pickups", () => {
    const sample = salesMix([order({ wholesale: true }), order({ wholesale: true, fulfillment: "pickup" }),
      order({ fulfillment: "pickup" }), order({ paidAt: null, orderNum: "UNDATED" })], range.from, range.to);
    expect(sample.undatedOrders).toEqual([{ id: "order", orderNum: "UNDATED" }]);
    const model = estimateMargins(sample, costs, 300, 5000, false);
    expect(model.net).toBe(6600);
    expect(model.customers[0]).toMatchObject({ count: 2, deliveries: 1, net: 4400, contribution: 2500 });
    expect(model.customers[1]).toMatchObject({ count: 1, deliveries: 0, net: 2200, contribution: 1400 });
    const noShipping = estimateMargins(sample, costs, null, 5000, false);
    expect(noShipping.customers[0].contribution).toBeNull();
    expect(noShipping.customers[1].contribution).toBe(1400);
  });
  it("uses physical pieces, includes gifts and takes discounts, tips and refunds only once", () => {
    const model = estimateMargins(mix, costs, 300, 5000, false);
    expect(model.products.map(row => [row.units, row.margin])).toEqual([[6, 900], [2, -100]]);
    expect(model.channels[0]).toMatchObject({ net: 2200, fees: 100, contribution: 1100 });
    expect(model.target).toBe(10000);
  });
  it("respects New York boundaries and excludes cancelled, unpaid and fully refunded orders", () => {
    const sample = salesMix([order(), order({ paidAt: Date.parse("2026-03-18T04:00Z") }), order({ cancelledAt: 100 }),
      order({ paymentStatus: "refunded" }), order({ paidAt: null }), order({ paymentStatus: "pending" })], range.from, range.to);
    expect(sample.channels.delivery.count).toBe(1);
    expect(sample.undated).toBe(1);
    expect(estimateMargins(sample, costs, 300, 5000, false).target).toBeNull();
  });
  it("distinguishes missing costs from zero and keeps pickup independent", () => {
    expect(estimateMargins(mix, costs, null, 5000, false).channels[0].contribution).toBeNull();
    expect(estimateMargins(mix, new Map(), 0, 5000, false).target).toBeNull();
    const pickup = salesMix([order({ fulfillment: "pickup" })], range.from, range.to);
    expect(estimateMargins(pickup, costs, null, 5000, false).channels[1].contribution).toBe(1400);
    expect(estimateMargins(mix, costs, 0, 5000, false).channels[0].contribution).toBe(1400);
  });
  it("withholds a target for partial history, missing fixed costs and nonpositive contribution", () => {
    expect(estimateMargins(mix, costs, 0, 5000, true).target).toBeNull();
    expect(estimateMargins(mix, costs, 0, null, false).target).toBeNull();
    expect(estimateMargins(mix, costs, 1500, 5000, false).target).toBeNull();
  });
});
