import { zelleOrderConfirmed } from "./zelleConfirmation";
import type { Order } from "./types";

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
  if (o.fulfillment === "delivery" && !o.confirmedDate) return false;
  return true;
}
