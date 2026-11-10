import { expect, it } from "vitest";
import { customerOrderSummary, customerOrderStatus } from "../customerOrderSummary";
import type { Order } from "../types";
const order = { id: "one", orderNum: "NOT-1", userId: "manual", source: "manual", customerName: "Customer", customerEmail: "customer@example.test", customerPhone: "2125550100", status: 2, fulfillment: "delivery", pickupDate: "2026-10-25", confirmedDate: null, timeSlot: "midday", totalCents: 3500, deliveryFeeCents: 500, paymentMethod: "zelle", paymentStatus: "pending", items: [{ name: "Classics", qty: 1, unit: "dozen", lineTotalCents: 3000 }], address: { line1: "10 Original St", city: "New York", zip: "10001", lat: 40.7, lng: -73.9 }, manualCustomerAddressPending: { line1: "20 Proposed St", city: "New York", zip: "10002" }, adminNote: "SECRET INTERNAL", stripeCustomerId: "cus_secret", stripePaymentIntentId: "pi_secret", zelleProofUrl: "https://private.example/receipt", createdAt: 10 } as unknown as Order;
it("returns status, dates and item/payment detail without leaking internal order fields", () => {
  const summary = customerOrderSummary(order), text = JSON.stringify(summary);
  expect(summary).toMatchObject({ status: 2, confirmedDate: null, requestedDate: "2026-10-25", subtotalCents: 3000, deliveryFeeCents: 500, totalCents: 3500, proofReceived: true, canUploadProof: false });
  for (const secret of ["SECRET INTERNAL", "cus_secret", "pi_secret", "private.example", '"lat"', '"lng"', '"userId"']) expect(text).not.toContain(secret);
  expect(summary.address?.line1).toBe("10 Original St"); expect(summary.pendingAddress?.line1).toBe("20 Proposed St");
});
it("allows Zelle details and proof for pickup, but not for an unapproved delivery", () => {
  const pickup = customerOrderSummary({ ...order, status: 0, fulfillment: "pickup", zelleProofUrl: null });
  expect(pickup.canUploadProof).toBe(true);
  const awaitingDelivery = customerOrderSummary({ ...order, status: 0, fulfillment: "delivery", confirmedDate: null, zelleProofUrl: null });
  expect(awaitingDelivery.canUploadProof).toBe(false);
  const approved = customerOrderSummary({ ...order, status: 0, confirmedDate: "2026-11-26", zelleProofUrl: null });
  expect(approved.canUploadProof).toBe(true);
});
it("keeps order progress separate from payment and receipt verification", () => {
  const summary = customerOrderSummary({ ...order, status: 3 });
  expect(customerOrderStatus(summary, "es")).toBe("En camino"); expect(summary.paymentStatus).toBe("pending"); expect(summary.canEditDetails).toBe(false);
  expect(customerOrderSummary({ ...order, paymentStatus: "paid", zelleProofUrl: null }).canUploadProof).toBe(false);
});
it.each(["es", "en"] as const)("supports cancellation and pickup completion without inventing delivery (%s)", locale => {
  const summary = customerOrderSummary({ ...order, status: 4, fulfillment: "pickup" });
  expect(customerOrderStatus(summary, locale)).toBe(locale === "en" ? "Picked up" : "Retirado");
  const cancelled = customerOrderSummary({ ...order, cancelledAt: 123 });
  expect(customerOrderStatus(cancelled, locale)).toBe(locale === "en" ? "Cancelled" : "Cancelado");
  expect(cancelled.canUploadProof).toBe(false); expect(cancelled.canEditDetails).toBe(false);
});
