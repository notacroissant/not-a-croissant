import { zelleOrderConfirmed } from "./zelleConfirmation";
import type { Order } from "./types";

/** Customer presentation only. Never rewrites the persisted production stage. */
export function awaitingCoordination(o: Order): boolean {
  return !o.cancelledAt && o.paymentStatus !== "refunded" && o.paymentStatus !== "paid"
    && o.fulfillment === "delivery" && !o.confirmedDate;
}

export function confirmationState(o: Order) {
  if (o.cancelledAt || o.paymentStatus === "refunded") return "cancelled";
  if (o.paymentStatus === "paid") return "paid";
  if (awaitingCoordination(o)) return "coordination";
  if (o.paymentStatus === "failed") return "failed";
  if (o.paymentMethod === "zelle") return o.zelleProofUrl ? "zelleReview" : "zellePending";
  return "pending";
}

/**
 * True when the order is waiting on the CUSTOMER to do something — i.e. it shows
 * a "Pagar ahora" button or a Zelle receipt upload. Excludes:
 *  - cancelled or already-paid orders,
 *  - delivery reservations still waiting on us to confirm the date
 *    (the customer can't pay until `confirmedDate` is set).
 *
 * Shared by "Mis pedidos" (to surface these first) and the shop banner.
 */
export function needsAction(o: Order): boolean {
  if (o.cancelledAt) return false;
  if (o.paymentStatus === "paid" || o.paymentStatus === "refunded" || zelleOrderConfirmed(o)) return false;
  if (o.paymentMethod === "zelle" && o.zelleProofUrl) return false; // Awaiting staff/bank review, not customer action.
  if (awaitingCoordination(o)) return false;
  return true;
}
