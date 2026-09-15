import { describe, expect, it } from "vitest";
import { isPreparation, kitchenConfig, kitchenDate, physicalUnits, preparationFor, productionFor, productionSignature, toKitchenOrder, validKitchenDate } from "../kitchen";
import { kitchenDemo } from "../kitchenDemo";
import type { Order, OrderItem } from "../types";

const DAY = "2026-09-17";
const config = kitchenConfig();
const line = (productId: string, qty: number, unit: "dozen" | "unit" = "dozen") => ({ productId, qty, unit, name: productId, unitPriceCents: 3000, lineTotalCents: 3000, emoji: "" } satisfies OrderItem);
const order = (patch: Partial<Order> = {}) => ({ id: "test1", orderNum: "TEST", items: [line("cf", 1)], status: 0, fulfillment: "pickup", confirmedDate: DAY, pickupDate: DAY, paymentStatus: "paid", createdAt: 100, ...patch } as Order);
const project = (o: Order) => toKitchenOrder(o, {}, config, "", "v1", "staff", false);

describe("physical production quantities", () => {
  it("converts dozens and half dozens without treating unit-priced fillings as dozens", () => {
    expect(physicalUnits(line("cf", 2))).toBe(24);
    expect(physicalUnits(line("cf", 0.5))).toBe(6);
    expect(physicalUnits(line("dl", 18, "unit"))).toBe(18);
  });
  it("does not guess a whole pastry from invalid quantities", () => {
    for (const qty of [-1, 0, Infinity, NaN, 0.3]) expect(physicalUnits(line("cf", qty))).toBeNull();
    expect(physicalUnits(line("dl", 0.5, "unit"))).toBeNull();
  });
  it("keeps frozen products out of oven and includes fillings once", () => {
    const p = productionFor([project(order({ items: [line("cf", 2), line("cz", 1.5), line("dl", 6, "unit"), line("jq", 3, "unit")] }))], DAY);
    expect(p).toMatchObject({ bake: 33, frozen: 18, filled: 9, bakePending: 33, frozenPending: 18 });
  });
  it("uses the confirmed date even if a booking was originally for another day", () => {
    const view = project(order({ confirmedDate: "2026-09-18" }));
    expect(productionFor([view], DAY).bake).toBe(0);
    expect(productionFor([view], "2026-09-18").bake).toBe(12);
  });
  it("does not count unconfirmed or unpaid bookings in approved production", () => {
    const views = [project(order({ confirmedDate: null })), project(order({ paymentStatus: "pending" }))];
    expect(productionFor(views, DAY)).toMatchObject({ bake: 0, forecastBake: 24 });
  });
  it("shows all 30 requested units when every order still needs review", () => {
    const views = [project(order({ confirmedDate: null })), project(order({ paymentStatus: "pending", items: [line("cf", 1.5)] }))];
    const p = productionFor(views, DAY);
    expect(p).toMatchObject({ bake: 0, bakePending: 0, forecastBake: 30, forecastQuantitiesComplete: true });
    expect(p.plannedRows).toHaveLength(1);
    expect(p.plannedRows[0]).toMatchObject({ expected: 30, review: 30, pending: 0, total: 0 });
    expect(views.every(o => o.stage === "review")).toBe(true);
  });
  it("moves reviewed quantities into confirmed production without doubling the plan", () => {
    const request = order({ paymentStatus: "pending", items: [line("cf", 1), line("cz", 0.5), line("dl", 3, "unit")] });
    const before = productionFor([project(request)], DAY);
    const approved = toKitchenOrder(request, { approvedSignature: productionSignature(request) }, config, "", "v2", "staff", false);
    const after = productionFor([approved], DAY);
    expect(before.plannedRows.map(r => r.expected)).toEqual(after.plannedRows.map(r => r.expected));
    expect(after.forecastBake).toBe(0);
    expect(after.bakePending).toBe(15);
    expect(after.frozenPending).toBe(6);
    expect(after.plannedRows.reduce((n, r) => n + r.review, 0)).toBe(0);
    expect(approved.paid).toBe(false);
  });
  it("keeps other dates, undated, cancelled and refunded orders out of the daily plan", () => {
    const views = [project(order()), project(order({ confirmedDate: "2026-09-18" })), project(order({ confirmedDate: null, pickupDate: null })), project(order({ cancelledAt: 1 })), project(order({ paymentStatus: "refunded" }))];
    expect(productionFor(views, DAY).plannedRows[0]).toMatchObject({ expected: 12, review: 0 });
  });
  it("keeps products with invalid or unknown quantities visible without claiming a complete forecast", () => {
    const p = productionFor([project(order({ items: [line("cf", 0.3), line("new-product", 1)] }))], DAY);
    expect(p.forecastQuantitiesComplete).toBe(false);
    expect(p.plannedRows.find(r => r.id === "cf:bake")).toMatchObject({ quantitiesComplete: false });
    expect(p.plannedRows.find(r => r.id === "new-product:unknown")).toMatchObject({ expected: 12 });
  });
  it("does not erase the day's total when orders become ready or delivered", () => {
    const views = [0, 1, 2, 4].map(status => project(order({ status: status as Order["status"] })));
    const p = productionFor(views, DAY);
    expect(p).toMatchObject({ bake: 48, bakePending: 12 });
    expect(p.rows[0]).toMatchObject({ total: 48, pending: 12, working: 12, ready: 24 });
  });
  it("excludes cancelled, refunded and explicitly labelled test orders", () => {
    const excluded = [project(order({ cancelledAt: 1 })), project(order({ paymentStatus: "refunded" })), toKitchenOrder(order(), {}, config, "PEDIDO DE PRUEBA. NO PREPARAR.", "v1", "staff", false)];
    expect(excluded.every(o => o.stage === "excluded")).toBe(true);
    expect(productionFor(excluded, DAY).bake).toBe(0);
  });
  it("preserves physical quantities independently of prices and catalog names", () => {
    const view = project(order({ items: [{ ...line("cf", 2), name: "Nombre anterior", unitPriceCents: 1, lineTotalCents: 1 }] }));
    expect(productionFor([view], DAY).bake).toBe(24);
  });
  it("does not assume new products belong in the oven", () => {
    expect(preparationFor("coffee", config)).toBe("unknown");
    expect(project(order({ items: [line("coffee", 1, "unit")] })).stage).toBe("review");
    expect(preparationFor("coffee", kitchenConfig({ kinds: { coffee: "other" } }))).toBe("other");
  });
  it("keeps the demo totals consistent for a mixed working day", () => {
    const p = productionFor(kitchenDemo(DAY).orders, DAY);
    expect(p).toMatchObject({ bake: 168, frozen: 48, filled: 72, bakePending: 60, frozenPending: 48 });
  });
  it("flags incomplete quantities in already-started orders instead of presenting partial totals as complete", () => {
    for (const items of [[], [line("unknown", 1)], [line("cf", 0.3)]]) {
      const p = productionFor([project(order({ status: 1, items }))], DAY);
      expect(p.quantitiesComplete).toBe(false);
    }
    expect(productionFor([project(order())], DAY).quantitiesComplete).toBe(true);
  });
  it("requires actual preparation strings and ignores inherited object properties", () => {
    expect(isPreparation(["bake"])).toBe(false);
    expect(preparationFor("toString", config)).toBe("unknown");
    expect(preparationFor("__proto__", config)).toBe("unknown");
  });
});
describe("operational controls and projection", () => {
  it("uses New York dates across UTC midnight and daylight saving time", () => {
    expect(kitchenDate(new Date("2026-09-17T02:00:00Z"))).toBe("2026-09-16");
    expect(kitchenDate(new Date("2026-12-17T04:30:00Z"))).toBe("2026-12-16");
  });
  it("rejects non-calendar dates", () => {
    expect(validKitchenDate("2026-02-30")).toBe(false);
    expect(validKitchenDate("2028-02-29")).toBe(true);
  });
  it("releases unpaid preparation explicitly without declaring a payment", () => {
    const o = order({ paymentStatus: "pending" });
    const view = toKitchenOrder(o, { approvedSignature: productionSignature(o) }, config, "", "v1", "staff", false);
    expect(view).toMatchObject({ stage: "queued", paid: false, approved: true });
    const changed = toKitchenOrder({ ...o, items: [line("cf", 5)] }, { approvedSignature: productionSignature(o) }, config, "", "v2", "staff", false);
    expect(changed.stage).toBe("review");
  });
  it("requires review again if an unpaid production date changes", () => {
    const o = order({ paymentStatus: "pending" });
    const changed = toKitchenOrder({ ...o, confirmedDate: "2026-09-18" }, { approvedSignature: productionSignature(o) }, config, "", "v1", "staff", false);
    expect(changed.approved).toBe(false);
  });
  it("never exposes financial records, contact details or private notes to the kitchen role", () => {
    const view = project(order({ customerEmail: "private@example.com", customerPhone: "private-phone", totalCents: 55500, userId: "private-user", stripePaymentIntentId: "pi_private", zelleProofUrl: "https://private-receipt", address: { line1: "private-address" } as Order["address"], adminNote: "private-note" }));
    const json = JSON.stringify(view);
    expect(json).not.toMatch(/private-|private@|55500|pi_private/);
    expect(view).not.toHaveProperty("totalCents");
  });
  it("limits undo to the latest matching state, person and one-minute window", () => {
    const o = order({ status: 1 });
    const lastAction = { from: 0 as const, to: 1 as const, at: 1000, by: "staff", signature: productionSignature(o) };
    const view = (uid: string, now: number) => toKitchenOrder(o, { lastAction }, config, "", "v1", uid, false, now);
    expect(view("staff", 2000).canUndo).toBe(true);
    expect(view("someone-else", 2000).canUndo).toBe(false);
    expect(view("staff", 62000).canUndo).toBe(false);
    expect(toKitchenOrder({ ...o, status: 2 }, { lastAction }, config, "", "v2", "staff", false, 2000).canUndo).toBe(false);
  });
});
