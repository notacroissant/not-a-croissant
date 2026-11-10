import { describe, it, expect } from "vitest";
import { needsAction } from "../orderState";
import type { Order } from "../types";

function mk(o: Partial<Order>): Order {
  return {
    fulfillment: "pickup",
    paymentStatus: "pending",
    cancelledAt: null,
    confirmedDate: null,
    ...o,
  } as Order;
}

describe("needsAction", () => {
  it("pickup pending → needs action", () => {
    expect(needsAction(mk({}))).toBe(true);
  });

  it("paid → no action", () => {
    expect(needsAction(mk({ paymentStatus: "paid" }))).toBe(false);
  });

  it("Zelle receipt submitted → wait for staff, no further customer action", () => {
    expect(needsAction(mk({ paymentMethod: "zelle", zelleProofUrl: "private", paymentStatus: "pending" }))).toBe(false);
  });

  it("cancelled → no action", () => {
    expect(needsAction(mk({ cancelledAt: 123 }))).toBe(false);
  });

  it("delivery without confirmed date → no action (waiting on the obrador)", () => {
    expect(needsAction(mk({ fulfillment: "delivery", confirmedDate: null }))).toBe(false);
  });

  it("delivery with confirmed date, unpaid → needs action", () => {
    expect(needsAction(mk({ fulfillment: "delivery", confirmedDate: "2026-07-22" }))).toBe(true);
  });
});
