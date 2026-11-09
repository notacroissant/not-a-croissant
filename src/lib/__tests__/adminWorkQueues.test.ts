import { describe, expect, it } from "vitest";
import { awaitsHandoff, needsCoordination, needsPaymentReview, awaitingCustomerProof } from "../adminWorkQueues";
import type { Order } from "../types";

const order = (patch: Partial<Order> = {}) => ({ id: "one", orderNum: "NOT-1", customerName: "Ejemplo", items: [], totalCents: 3000, paymentStatus: "paid", paymentMethod: "zelle", fulfillment: "pickup", confirmedDate: "2026-10-23", status: 1, ...patch }) as Order;
describe("daily work queues", () => {
  it("keeps delivery details in coordination even when a date is confirmed", () => {
    expect(needsCoordination(order({ fulfillment: "delivery", address: null }))).toBe(true);
    expect(needsCoordination(order({ confirmedDate: null }))).toBe(true);
    expect(needsCoordination(order({ status: 4, confirmedDate: null }))).toBe(false);
    expect(needsCoordination(order({ cancelledAt: 1, confirmedDate: null }))).toBe(false);
  });
  it("keeps Zelle without a receipt visible as customer-waiting but not an urgent staff review", () => {
    const waiting = order({ status: 0, paymentStatus: "pending", zelleProofUrl: null });
    expect(awaitingCustomerProof(waiting)).toBe(true);
    expect(needsPaymentReview(waiting)).toBe(false);
    const submitted = { ...waiting, zelleProofUrl: "proof" };
    expect(awaitingCustomerProof(submitted)).toBe(false);
    expect(needsPaymentReview(submitted)).toBe(true);
    expect(awaitingCustomerProof(order({ status: 0, paymentStatus: "paid" }))).toBe(false);
    const unapprovedDelivery = order({ status: 0, paymentStatus: "pending", fulfillment: "delivery", confirmedDate: null });
    expect(awaitingCustomerProof(unapprovedDelivery)).toBe(false);
  });
  it("keeps delivered balances, failed payments and unresolved refunds visible", () => {
    expect(needsPaymentReview(order({ status: 4, balanceDueCents: 500 }))).toBe(true);
    expect(needsPaymentReview(order({ paymentStatus: "failed" }))).toBe(true);
    expect(needsPaymentReview(order({ stripeInvoiceSyncReview: "Revisar" }))).toBe(true);
    expect(needsPaymentReview(order({ cancelledAt: 1, refundOperation: { status: "review" } as Order["refundOperation"] }))).toBe(true);
    expect(needsPaymentReview(order({ cancelledAt: 1, paymentStatus: "pending" }))).toBe(false);
    expect(needsPaymentReview(order())).toBe(false);
  });
  it("lists prepared and dispatched orders without losing undated or old deliveries", () => {
    expect(awaitsHandoff(order({ status: 2, confirmedDate: null }))).toBe(true);
    expect(awaitsHandoff(order({ status: 3, confirmedDate: "2026-01-01" }))).toBe(true);
    expect(awaitsHandoff(order({ status: 1 }))).toBe(false);
    expect(awaitsHandoff(order({ status: 4 }))).toBe(false);
    expect(awaitsHandoff(order({ status: 2, paymentStatus: "refunded" }))).toBe(false);
  });
  it("excludes test orders from every operational counter", () => {
    const testOrder = order({ adminNote: "Pedido de prueba", status: 2, confirmedDate: null, paymentStatus: "pending" });
    for (const matches of [awaitsHandoff, needsCoordination, needsPaymentReview]) expect(matches(testOrder)).toBe(false);
  });
});
