import { describe, expect, it } from "vitest";
import { customerOrderSummary } from "../customerOrderSummary";
import { customerOrderNextStep } from "../customerOrderNextStep";
import type { Order } from "../types";
const base = { status: 0, customerName: "Test", customerPhone: "2125550100", fulfillment: "pickup", paymentStatus: "pending", items: [] } as unknown as Order;
const guidance = (patch: Partial<Order>, locale: "es" | "en" = "es") => customerOrderNextStep(customerOrderSummary({ ...base, ...patch }), locale);
describe("customer's next step", () => {
  it("does not request payment before the date is confirmed", () => {
    expect(guidance({})).toEqual({ message: expect.stringContaining("antes de pagar"), action: null });
  });
  it("points an unpaid pickup customer to the transfer recipient and receipt even before date coordination", () => {
    const result = guidance({ source: "manual", userId: "manual", orderNum: "NOT-1",
      paymentMethod: "zelle", totalCents: 1500, fulfillment: "pickup" });
    expect(result).toMatchObject({ action: "payment", message: expect.stringContaining("titular") });
  });
  it("never invites Zelle payment for an unapproved delivery", () => {
    const result = guidance({ source: "manual", userId: "manual", orderNum: "NOT-1",
      paymentMethod: "zelle", totalCents: 1500, fulfillment: "delivery", confirmedDate: null, address: { line1: "123 Test St", line2: null, city: "New York", zip: "10001", lat: null, lng: null, instructions: null } });
    expect(result).toMatchObject({ action: null, message: expect.stringContaining("antes de pagar") });
  });
  it("does not tell a paid customer to pay or claim the date is confirmed", () => {
    expect(guidance({ paymentStatus: "paid" }).message).toContain("Todavía estamos coordinando");
  });
  it("prioritizes receipt verification without inviting another payment", () => {
    expect(guidance({ zelleProofUrl: "private" }).message).toContain("No vuelvas a pagar");
    expect(guidance({ zelleProofUrl: "private" }).action).toBeNull();
  });
  it("does not hide an additional balance behind paid status", () => {
    expect(guidance({ paymentStatus: "paid", balanceDueCents: 500 }).action).toBe("payment");
  });
  it("does not invite changes or payment for closed orders", () => {
    expect(guidance({ cancelledAt: 123, customerName: "", balanceDueCents: 500 }).action).toBeNull();
    expect(guidance({ paymentStatus: "refunded" }).message).toContain("cerrado");
  });
  it("asks only for missing details", () => {
    expect(guidance({ customerName: "" }).action).toBe("details");
  });
  it("does not tell a pickup customer to do nothing when the order is ready", () => {
    expect(guidance({ status: 2, paymentStatus: "paid" }).message).toContain("listo para retirar");
  });
  it("provides English guidance", () => {
    expect(guidance({}, "en").message).toContain("before paying");
    expect(guidance({ paymentStatus: "failed" }, "en").message).toContain("before paying again");
  });
});
