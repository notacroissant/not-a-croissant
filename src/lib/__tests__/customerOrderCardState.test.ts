import { describe, it, expect } from "vitest";
import { customerOrderCardState, groupCustomerOrders } from "../customerOrderCardState";
import type { Order } from "../types";

const sample = (patch: Partial<Order> = {}) => ({
  id: "order-1", orderNum: "NAC-ABC", status: 0, fulfillment: "pickup", paymentMethod: "zelle",
  paymentStatus: "pending", totalCents: 1500, confirmedDate: null, createdAt: 1,
  items: [], ...patch,
}) as Order;

describe("customer order clarity", () => {
  it("requires action only for a saved Zelle order without a receipt", () => {
    expect(customerOrderCardState(sample(), "en")).toMatchObject({
      group: "action", action: "zelle", title: "Complete your Zelle payment",
    });
    expect(customerOrderCardState(sample(), "es").description).toContain("comprobante");
  });
  it("stops asking for a second transfer when a Zelle receipt is attached", () => {
    expect(customerOrderCardState(sample({ zelleProofUrl: "private-url" }), "en")).toMatchObject({
      group: "progress", action: "none", title: "Zelle receipt under review",
    });
  });
  it("does not ask for payment while NOT confirms a delivery date", () => {
    expect(customerOrderCardState(sample({ fulfillment: "delivery", confirmedDate: null }), "es")).toMatchObject({
      group: "progress", action: "none", title: "Fecha de entrega por confirmar",
    });
  });
  it("tells a customer to contact NOT after a failed payment without retrying blindly", () => {
    expect(customerOrderCardState(sample({ paymentStatus: "failed" }), "en")).toMatchObject({ group: "action", action: "contact" });
  });
  it("uses real production progress on paid orders, not the payment status as the stage", () => {
    expect(customerOrderCardState(sample({ paymentStatus: "paid", status: 2 }), "en").title).toBe("Ready for pickup");
    expect(customerOrderCardState(sample({ paymentStatus: "paid", status: 3, fulfillment: "delivery" }), "en").title).toBe("Your order is on the way");
    expect(customerOrderCardState(sample({ paymentStatus: "paid", status: 0, confirmedDate: null }), "es").description).toContain("coordinando");
  });
  it("moves cancelled, refunded and fulfilled orders out of active queues", () => {
    const waiting = sample({ id: "waiting" });
    const cancelled = sample({ id: "cancelled", cancelledAt: 100 });
    const refunded = sample({ id: "refunded", paymentStatus: "refunded" });
    const completed = sample({ id: "completed", status: 4, paymentStatus: "paid" });
    const progressing = sample({ id: "progress", paymentStatus: "paid" });
    const groups = groupCustomerOrders([waiting, cancelled, progressing, refunded, completed]);
    expect(groups.action.map(o => o.id)).toEqual(["waiting"]);
    expect(groups.progress.map(o => o.id)).toEqual(["progress"]);
    expect(groups.history.map(o => o.id)).toEqual(["cancelled", "refunded", "completed"]);
  });
  it("never labels a refunded or cancelled order as payment pending", () => {
    expect(customerOrderCardState(sample({ cancelledAt: 11 }), "en")).toMatchObject({ group: "history", action: "none", title: "Order cancelled" });
    expect(customerOrderCardState(sample({ paymentStatus: "refunded" }), "es")).toMatchObject({ group: "history", title: "Pedido reembolsado" });
  });
});
