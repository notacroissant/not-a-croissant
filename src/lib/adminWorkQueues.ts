import type { Order } from "./types";
import { isTestOrder } from "./kitchen";
import { adminOrderAttention, adminPaymentSummary, zelleAwaitingCustomer } from "./adminOrderAttention";

/** Shared display queues. Opening a queue never authorizes a state or payment change. */
export function operationalOrder(order: Order) {
  return !isTestOrder(order, order.adminNote || "") && !order.cancelledAt && order.paymentStatus !== "refunded";
}

export function needsCoordination(order: Order) {
  if (!operationalOrder(order) || order.status >= 4) return false;
  const kind = adminOrderAttention(order).kind;
  return kind === "address" || kind === "date";
}

export function awaitingCustomerProof(order: Order) { return operationalOrder(order) && zelleAwaitingCustomer(order); }

export function needsPaymentReview(order: Order) {
  if (isTestOrder(order, order.adminNote || "")) return false;
  if (order.refundOperation && order.refundOperation.status !== "completed") return true;
  return operationalOrder(order) && (!awaitingCustomerProof(order) || !!order.stripeInvoiceSyncReview) && (!!order.stripeInvoiceSyncReview || adminPaymentSummary(order).dueCents > 0);
}

export function awaitsHandoff(order: Order) {
  return operationalOrder(order) && (order.status === 2 || order.status === 3);
}
