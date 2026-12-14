import type { Order } from "./types";

/** The driver role is a restricted customer-data capability, not a team-wide pass. */
export function mayDriverViewOrder(
  order: Pick<Order, "assignedDriverUid" | "fulfillment" | "cancelledAt">,
  uid: string,
): boolean {
  return Boolean(uid) && order.assignedDriverUid === uid &&
    order.fulfillment === "delivery" && !order.cancelledAt;
}

/** Drivers may only dispatch and complete an already-prepared delivery. */
export function mayDriverAdvanceOrder(
  order: Pick<Order, "assignedDriverUid" | "fulfillment" | "cancelledAt" | "status">,
  uid: string,
): boolean {
  return mayDriverViewOrder(order, uid) && (order.status === 2 || order.status === 3);
}
