import { expect, it } from "vitest";
import { emptyValues, productCosts, validValues } from "../productCosts";
import { estimateMargins, periodEstimate, salesMix } from "../profitability";
import type { Order } from "../types";

const base = { name: "Example", id: "example", food: 240, box: 120, pieces: 12 };
const values = { ...emptyValues(), white: 1, whiteLb: 1, brown: 2, brownLb: 1, whiteG: 453.59237, brownG: 453.59237,
  syrupYield: 10, bags: 5, bagCount: 50, capacity: 20, roll: 10, dulce: 20, weight: 2, portion: 10,
  ham: 1, hamSlices: 10, hamUsed: 1, cheese: 4, cheeseSlices: 10, cheeseUsed: 1,
  yolks: 1, eggs: 6, milk: 1, milkMl: 378.5411784, starch: 1, starchG: 45.359237, sugarG: 45.359237, creamYield: 10 };

it("keeps incomplete fillings and packaging separate and applies syrup once", () => {
  const { costs, cream } = productCosts(values, base);
  expect(cream).toBeCloseTo(40);
  expect(costs.get("cf")?.retail).toBeCloseTo(32.5);
  expect(costs.get("cp")?.retail).toBeNull();
  expect(costs.get("dl")?.retail).toBeCloseTo(42.5);
  expect(costs.get("jq")?.retail).toBeCloseTo(82.5);
  expect(costs.get("cz")).toEqual({ wholesale: 23, retail: null });
  const updated = productCosts({ ...values, length: 100, cut: 6, vanilla: 0 }, base);
  expect(updated.costs.get("cz")?.retail).toBeCloseTo(27.5);
  expect(updated.costs.get("cp")?.retail).toBeCloseTo(36.5);
  expect(productCosts(values).costs.get("cf")?.retail).toBeNull();
});
it("rejects invalid measurements and extra keys, allows intentional zeros", () => {
  expect(validValues({ ...values, vanilla: 0, delivery: 0 })).toBe(true);
  for (const patch of [{ length: 5, cut: 6 }, { extra: 2 }, { ham: NaN }, { monthly: -1 }, { capacity: 0 }, { creamYield: "10" }])
    expect(validValues({ ...values, ...patch })).toBe(false);
});
const order = (wholesale: boolean) => ({ paidAt: Date.parse("2026-01-11T15:00Z"), paymentStatus: "paid",
  wholesale, fulfillment: wholesale ? "delivery" : "pickup", totalCents: 1200, stripeFeeCents: 10,
  items: [{ productId: "cz", name: "Test", qty: 1, unit: "dozen", lineTotalCents: 1200 }] }) as Order;
const mix = salesMix([order(true), order(false)], "2026-01-01", "2026-01-31");
it("keeps wholesale visible while retail is missing and reconciles channels", () => {
  const report = estimateMargins(mix, productCosts(values, base).costs, 100, 0, false);
  expect(report.materials).toBeNull();
  expect(report.products[0].tiers.map(t => t.margin)).toEqual([924, null]);
  expect(report.customers.map(t => t.contribution)).toEqual([814, null]);
  expect(report.channels.map(t => t.contribution)).toEqual([814, null]);
  expect(report.target).toBeNull();
});
it("does not subtract purchases, delivery or fees twice", () => {
  const report = estimateMargins(mix, new Map([["cz", { wholesale: 20, retail: 30 }]]), 100, 0, false);
  expect(report.materials).toBe(600);
  const period = { activity: true, reasons: [], income: 2400, categories: [
    { id: "fees", movement: 30 }, { id: "ingredients", movement: 500 }, { id: "packaging", movement: 120 },
    { id: "delivery", movement: 70 }, { id: "utilities", movement: 200 },
  ] } as Parameters<typeof periodEstimate>[1];
  expect(periodEstimate(report, period, 100, 0, false).remaining).toBe(1500);
  expect(periodEstimate(report, period, 100, null, false).remaining).toBeNull();
  expect(periodEstimate(report, period, 100, 0, true)).toMatchObject({ matched: false, fees: 20, remaining: 1680 });
});
