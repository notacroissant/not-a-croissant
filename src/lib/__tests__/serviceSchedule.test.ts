import { describe, expect, it } from "vitest";
import { deliveryDateWarning, deliverySchedule, deliveryWindowLabel, effectiveTimeSlot, isDeliveryDate, isServiceDateValid, isTimeSlot, matchesSlot, minServiceDate, nextServiceDateChangeAt, orderTimeWindowLabel, publicTimeSlotWarning, schedulePatchError, serviceDateWarning, serviceOrderCutoff, timeSlotLabel, validServiceDate, weeklyServiceDate } from "../serviceSchedule";
import { isPickupDateValid, minPickupDate } from "../format";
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
  it("opens a holiday only through an explicit admin exception", () => {
    expect(isDeliveryDate("2026-11-26", deliverySchedule())).toBe(false);
    expect(isDeliveryDate("2026-11-26", deliverySchedule({ deliveryExceptions: { "2026-11-26": true } }))).toBe(true);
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

describe("public delivery window and real 24-hour lead time", () => {
  it("has one 9 AM–noon window and rejects crafted midday deliveries", () => {
    expect(deliverySchedule()).toMatchObject({ deliveryWindowStart: "09:00", deliveryWindowEnd: "12:00" });
    expect(publicTimeSlotWarning("morning", "delivery")).toBeNull();
    expect(publicTimeSlotWarning(null, "delivery")).toBeNull();
    expect(publicTimeSlotWarning("midday", "delivery")).toContain("9:00");
    expect(publicTimeSlotWarning("midday", "pickup")).toBeNull();
    expect(deliveryWindowLabel({}, "en")).toBe("9:00 AM – 12:00 PM (New York time)");
  });
  it("displays a saved promise while preserving legacy and staff-agreed slots", () => {
    const saved = { fulfillment: "delivery", timeSlot: "morning", deliveryWindowStart: "10:00", deliveryWindowEnd: "13:00" };
    expect(orderTimeWindowLabel(saved, "en")).toBe("10:00 AM – 1:00 PM (New York time)");
    expect(orderTimeWindowLabel({ fulfillment: "delivery", timeSlot: "morning" }, "en")).toBe("Morning");
    expect(orderTimeWindowLabel({ ...saved, confirmedTimeSlot: "midday" }, "en")).toBe("Midday");
    expect(orderTimeWindowLabel({ ...saved, fulfillment: "pickup" }, "en")).toBe("Morning");
  });
  it("accepts Friday at exactly 9 AM for Saturday and closes it one millisecond later", () => {
    const cutoff = Date.parse("2026-12-11T14:00:00Z");
    expect(serviceOrderCutoff("2026-12-12", "delivery")).toBe(cutoff);
    expect(isServiceDateValid("2026-12-12", "delivery", {}, cutoff)).toBe(true);
    expect(isServiceDateValid("2026-12-12", "delivery", {}, cutoff + 1)).toBe(false);
    expect(minServiceDate("delivery", {}, cutoff)).toBe("2026-12-12");
    expect(minServiceDate("delivery", {}, cutoff + 1)).toBe("2026-12-13");
    expect(nextServiceDateChangeAt("delivery", {}, cutoff)).toBe(cutoff + 1);
  });
  it("lets Saturday orders before 9 AM choose Sunday, then advances to the next weekend", () => {
    const saturday = Date.parse("2026-12-12T14:00:00Z");
    expect(minServiceDate("delivery", {}, saturday)).toBe("2026-12-13");
    expect(minServiceDate("delivery", {}, saturday + 1)).toBe("2026-12-19");
    expect(isServiceDateValid("2026-12-14", "delivery", {}, saturday)).toBe(false);
  });
  it("uses actual elapsed hours across the spring DST change", () => {
    // Sunday 09:00 EDT is Saturday 08:00 EST + 24 real hours.
    const cutoff = Date.parse("2027-03-13T13:00:00Z");
    expect(serviceOrderCutoff("2027-03-14", "delivery")).toBe(cutoff);
    expect(isServiceDateValid("2027-03-14", "delivery", {}, cutoff)).toBe(true);
    expect(isServiceDateValid("2027-03-14", "delivery", {}, cutoff + 1)).toBe(false);
    expect(minServiceDate("delivery", {}, cutoff + 1)).toBe("2027-03-20");
  });
  it("uses actual elapsed hours across the autumn DST change", () => {
    // Sunday 09:00 EST is Saturday 10:00 EDT + 24 real hours.
    const cutoff = Date.parse("2027-11-06T14:00:00Z");
    expect(serviceOrderCutoff("2027-11-07", "delivery")).toBe(cutoff);
    expect(isServiceDateValid("2027-11-07", "delivery", {}, cutoff)).toBe(true);
    expect(isServiceDateValid("2027-11-07", "delivery", {}, cutoff + 1)).toBe(false);
  });
  it("uses an admin-saved window, weekdays and date exceptions", () => {
    const schedule = deliverySchedule({ deliveryDays: [1], deliveryExceptions: { "2026-12-15": true }, deliveryWindowStart: "10:30", deliveryWindowEnd: "13:30" });
    const cutoff = Date.parse("2026-12-13T15:30:00Z");
    expect(serviceOrderCutoff("2026-12-14", "delivery", schedule)).toBe(cutoff);
    expect(minServiceDate("delivery", schedule, cutoff)).toBe("2026-12-14");
    expect(minServiceDate("delivery", schedule, cutoff + 1)).toBe("2026-12-15");
    expect(serviceDateWarning("2026-12-14", "delivery", schedule, cutoff + 1, "en")).toContain("10:30 AM");
  });
  it("does not invent availability when recurring days are disabled", () => {
    const now = Date.parse("2026-12-09T14:00:00Z");
    expect(minServiceDate("delivery", { deliveryDays: [] }, now)).toBe("");
    expect(minServiceDate("delivery", { deliveryDays: [], deliveryExceptions: { "2029-12-24": true } }, now)).toBe("2029-12-24");
    expect(nextServiceDateChangeAt("delivery", { deliveryDays: [] }, now)).toBeNull();
  });
  it("preserves pickup's separate midnight rule, including DST", () => {
    for (const value of ["2026-12-11T14:00:00Z", "2027-03-13T13:00:00Z", "2027-03-14T05:00:00Z", "2027-11-07T04:30:00Z"]) {
      const now = new Date(value), minimum = minPickupDate(now);
      expect(minServiceDate("pickup", {}, now)).toBe(minimum);
      for (const date of [minimum, "2026-12-12", "2027-03-14", "2027-11-08"]) {
        expect(isServiceDateValid(date, "pickup", {}, now)).toBe(isPickupDateValid(date, now));
      }
    }
  });
  it("rejects malformed and overnight windows and impossible instants", () => {
    for (const patch of [
      { deliveryWindowStart: "9:00", deliveryWindowEnd: "12:00" },
      { deliveryWindowStart: "13:00", deliveryWindowEnd: "12:00" },
      { deliveryWindowStart: "09:00", deliveryWindowEnd: "09:00" },
      { deliveryWindowStart: "09:00" },
      { deliveryWindowStart: null, deliveryWindowEnd: "12:00" },
    ]) expect(schedulePatchError(patch)).not.toBeNull();
    expect(schedulePatchError({ deliveryWindowStart: "10:00", deliveryWindowEnd: "14:30" })).toBeNull();
    expect(minServiceDate("delivery", {}, NaN)).toBe("");
    expect(isServiceDateValid("2027-02-30", "delivery", {}, Date.now())).toBe(false);
    expect(isServiceDateValid("2027-03-14", "delivery", { deliveryWindowStart: "02:30", deliveryWindowEnd: "12:00" }, Date.parse("2027-03-12T00:00:00Z"))).toBe(false);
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
