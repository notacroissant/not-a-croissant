import { describe, expect, it } from "vitest";
import { deliveryDateWarning, deliverySchedule, effectiveTimeSlot, isDeliveryDate, isTimeSlot, matchesSlot, schedulePatchError, timeSlotLabel, validServiceDate, weeklyServiceDate } from "../serviceSchedule";
import { productionFor, productionSignature } from "../kitchen";
import { kitchenDemo } from "../kitchenDemo";
import { readKitchenLocation } from "../kitchenNavigation";
import { primerosLibres } from "@/components/useAgenda";
import type { Order } from "../types";

describe("delivery calendar", () => {
  it("defaults to Saturday and Sunday without limiting pickup", () => {
    const config = deliverySchedule();
    expect(isDeliveryDate("2026-09-19", config)).toBe(true);
    expect(isDeliveryDate("2026-09-20", config)).toBe(true);
    expect(isDeliveryDate("2026-09-18", config)).toBe(false);
    expect(deliveryDateWarning("2026-09-18", "pickup", config)).toBeNull();
  });
  it("enables only Thanksgiving Thursday 2026 and respects an explicit closure", () => {
    expect(isDeliveryDate("2026-11-26", deliverySchedule())).toBe(true);
    expect(isDeliveryDate("2026-11-19", deliverySchedule())).toBe(false);
    expect(isDeliveryDate("2026-12-03", deliverySchedule())).toBe(false);
    expect(isDeliveryDate("2026-11-26", deliverySchedule({ deliveryExceptions: { "2026-11-26": false } }))).toBe(false);
  });
  it("can open a weekday and close one weekend date", () => {
    const config = deliverySchedule({ deliveryExceptions: { "2026-09-18": true, "2026-09-19": false } });
    expect(isDeliveryDate("2026-09-18", config)).toBe(true);
    expect(isDeliveryDate("2026-09-19", config)).toBe(false);
    expect(isDeliveryDate("2026-09-26", config)).toBe(true);
  });
  it("schedules weekly deliveries on the enabled weekend without moving existing orders", () => {
    expect(weeklyServiceDate("2026-09-18", "delivery", {})).toBe("2026-09-19");
    expect(weeklyServiceDate("2026-09-18", "pickup", {})).toBe("2026-09-18");
    expect(weeklyServiceDate("2026-09-18", "delivery", { deliveryDays: [] })).toBeNull();
    expect(weeklyServiceDate("2026-09-18", "delivery", { blockedDates: ["2026-09-19"] })).toBe("2026-09-20");
  });
  it("keeps an intentionally empty weekly calendar closed", () => {
    expect(isDeliveryDate("2026-09-19", deliverySchedule({ deliveryDays: [] }))).toBe(false);
  });
  it("rejects impossible dates and malformed calendar writes", () => {
    expect(validServiceDate("2026-02-30")).toBe(false);
    expect(validServiceDate("2028-02-29")).toBe(true);
    for (const patch of [{ deliveryDays: [7] }, { deliveryDays: ["6"] }, { deliveryDays: null }, { deliveryExceptions: { "2026-02-30": true } }, { deliveryExceptions: { "2026-09-19": "true" } }]) expect(schedulePatchError(patch)).not.toBeNull();
    expect(schedulePatchError({ deliveryExceptions: {} })).toBeNull();
  });
  it("applies delivery dates before selecting the first available dates", () => {
    const days = ["2026-09-16", "2026-09-17", "2026-09-18", "2026-09-19", "2026-09-20", "2026-09-26"].map(fecha => ({ fecha, estado: "libre" as const, quedan: 10 }));
    expect(primerosLibres(days.filter(d => isDeliveryDate(d.fecha, deliverySchedule())), 1, 3)).toEqual(["2026-09-19", "2026-09-20", "2026-09-26"]);
  });
});
describe("order time slots and production", () => {
  it("uses the agreed slot, retaining unassigned historical orders", () => {
    expect(effectiveTimeSlot({ timeSlot: "morning", confirmedTimeSlot: "midday" })).toBe("midday");
    expect(effectiveTimeSlot({})).toBeNull();
    expect(isTimeSlot("afternoon")).toBe(false);
    expect(timeSlotLabel(null)).toMatch(/Sin franja/);
  });
  it("separates morning, midday and unassigned without losing the day total", () => {
    const date = "2026-09-19", orders = kitchenDemo(date).orders;
    const morning = productionFor(orders.filter(o => matchesSlot(o.timeSlot, "morning")), date);
    const midday = productionFor(orders.filter(o => matchesSlot(o.timeSlot, "midday")), date);
    const unassigned = productionFor(orders.filter(o => matchesSlot(o.timeSlot, "unassigned")), date);
    expect(morning).toMatchObject({ bake: 108, bakePending: 60, frozen: 0 });
    expect(midday).toMatchObject({ bake: 36, frozen: 48, frozenPending: 48 });
    expect(unassigned).toMatchObject({ bake: 24 });
    expect(morning.bake + midday.bake + unassigned.bake).toBe(productionFor(orders, date).bake);
  });
  it("preserves legacy approvals until the slot actually changes", () => {
    const order = { confirmedDate: "2026-09-19", pickupDate: "2026-09-19", fulfillment: "pickup", paymentStatus: "pending", items: [] } as unknown as Order;
    expect(productionSignature(order)).toBe(JSON.stringify([order.confirmedDate, order.pickupDate, "pickup", "pending", 0, []]));
    expect(productionSignature({ ...order, timeSlot: "morning" })).not.toBe(productionSignature(order));
  });
  it("restores the selected slot and rejects unknown URL values", () => {
    expect(readKitchenLocation("?date=2026-09-19&slot=midday").slot).toBe("midday");
    expect(readKitchenLocation("?slot=unassigned").slot).toBe("unassigned");
    expect(readKitchenLocation("?slot=night").slot).toBe("all");
  });
});
