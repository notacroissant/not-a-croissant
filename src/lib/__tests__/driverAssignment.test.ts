import { describe, expect, it } from "vitest";
import { mayDriverViewOrder, mayDriverAdvanceOrder } from "../driverAssignment";
import type { Order } from "../types";
const order = (patch: Partial<Order> = {}) => ({
  assignedDriverUid: "driver-one", fulfillment: "delivery", status: 2, cancelledAt: null, ...patch,
} as Order);
describe("scoped driver access", () => {
  it("refuses unassigned, other-driver, cancelled and pickup orders", () => {
    expect(mayDriverViewOrder(order(), "driver-one")).toBe(true);
    expect(mayDriverViewOrder(order(), "driver-two")).toBe(false);
    expect(mayDriverViewOrder(order({ assignedDriverUid: null }), "driver-one")).toBe(false);
    expect(mayDriverViewOrder(order({ cancelledAt: Date.now() }), "driver-one")).toBe(false);
    expect(mayDriverViewOrder(order({ fulfillment: "pickup" }), "driver-one")).toBe(false);
  });
  it("only allows delivery progression after the kitchen has made it ready", () => {
    expect(mayDriverAdvanceOrder(order({ status: 1 }), "driver-one")).toBe(false);
    expect(mayDriverAdvanceOrder(order({ status: 2 }), "driver-one")).toBe(true);
    expect(mayDriverAdvanceOrder(order({ status: 3 }), "driver-one")).toBe(true);
    expect(mayDriverAdvanceOrder(order({ status: 4 }), "driver-one")).toBe(false);
  });
});
