import { hasDeliveryPhoto } from "./deliveryPhoto";
import { manualPaymentBlocker } from "./manualOrderPaymentPolicy";
import { validContactPhone } from "./contactPhone";
import type { Order } from "./types";
import { effectiveTimeSlot } from "./serviceSchedule";
import type { PrivatePickupDetails } from "./pickupDetails";

const money = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
const timestamp = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
function address(value: Order["address"] | Order["manualCustomerAddressPending"]) {
  return value ? { line1: value.line1 || "", line2: value.line2 || null, city: value.city || "", zip: value.zip || "", instructions: value.instructions || null } : null;
}

/** Explicit customer-safe projection. Never return an Order by spreading it:
 * internal notes, costs, auth/payment secrets and driver coordinates stay private. */
export function customerOrderSummary(order: Order) {
  const cancelled = Boolean(order.cancelledAt);
  const closed = cancelled || order.paymentStatus === "refunded";
  const status = [0, 1, 2, 3, 4].includes(order.status) ? order.status : 0;
  const items = (order.items ?? []).map(item => ({
    name: item.name, qty: item.qty, unit: item.unit,
    lineTotalCents: money(item.lineTotalCents), gift: Boolean(item.promotionGift),
  }));
  const canEditDetails = !closed && status < 3;
  return {
    orderNum: order.orderNum,
    customerName: order.customerName ?? "", customerEmail: order.customerEmail ?? "", customerPhone: order.customerPhone ?? "",
    ...(hasDeliveryPhoto(order) ? { deliveryPhotoAt: order.deliveryPhotoAt } : {}),
    status, cancelled, paymentStatus: order.paymentStatus,
    fulfillment: order.fulfillment,
    date: order.confirmedDate || order.pickupDate || null,
    requestedDate: order.pickupDate || null, confirmedDate: order.confirmedDate || null,
    timeSlot: effectiveTimeSlot(order),
    ...(order.deliveryWindowStart && order.deliveryWindowEnd ? { deliveryWindowStart: order.deliveryWindowStart, deliveryWindowEnd: order.deliveryWindowEnd } : {}),
    createdAt: timestamp(order.createdAt), paidAt: timestamp(order.paidAt),
    totalCents: money(order.totalCents), subtotalCents: items.reduce((sum, item) => sum + item.lineTotalCents, 0),
    deliveryFeeCents: money(order.deliveryFeeCents), cardFeeCents: money(order.cardFeeCents),
    discountCents: money(order.discountCents), tipCents: money(order.tipCents),
    refundedCents: money(order.refundedCents), balanceDueCents: money(order.balanceDueCents),
    items, paymentMethod: order.paymentMethod,
    canEditDetails,
    canChangePayment: manualPaymentBlocker(order) === null,
    paymentBlocker: manualPaymentBlocker(order),
    canUploadProof: !closed && order.paymentMethod === "zelle" && order.paymentStatus === "pending" && !order.zelleProofUrl
      && (order.fulfillment !== "delivery" || !!order.confirmedDate),
    proofReceived: Boolean(order.zelleProofUrl),
    // A proposed address must not masquerade as the accepted delivery address.
    address: address(order.address), pendingAddress: address(order.manualCustomerAddressPending),
    detailsReceived: Boolean(order.manualCustomerDetailsAt),
    needsDetails: canEditDetails && (!order.customerName?.trim() || !validContactPhone(order.customerPhone) ||
      order.fulfillment === "delivery" && !order.address?.line1 && !order.manualCustomerAddressPending?.line1),
    customerNote: order.notes || null, submittedNote: order.manualCustomerNote || null,
  };
}
export type CustomerOrderSummary = ReturnType<typeof customerOrderSummary> & { pickupDetails?: PrivatePickupDetails | null };

/** The contents of a forwarded link before the recipient verifies their email. */
export function orderLinkTracking(order: Order) {
  const status = [0, 1, 2, 3, 4].includes(order.status) ? order.status : 0;
  return { orderNum: order.orderNum, status, fulfillment: order.fulfillment, cancelled: Boolean(order.cancelledAt) };
}

export type OrderLinkTracking = ReturnType<typeof orderLinkTracking>;
export type LockedOrderLink = { verified: false; canVerify: boolean; tracking: OrderLinkTracking };

export function guestOrderLinkSummary(order: Order) {
  const summary = customerOrderSummary(order);
  return {
    ...orderLinkTracking(order),
    ...(summary.deliveryPhotoAt ? { deliveryPhotoAt: summary.deliveryPhotoAt } : {}),
    paymentStatus: summary.paymentStatus,
    totalCents: summary.totalCents,
    date: summary.date,
    ...(summary.deliveryWindowStart && summary.deliveryWindowEnd ? { timeSlot: summary.timeSlot, deliveryWindowStart: summary.deliveryWindowStart, deliveryWindowEnd: summary.deliveryWindowEnd } : {}),
    address: summary.address ? { line1: summary.address.line1, line2: summary.address.line2, city: summary.address.city, zip: summary.address.zip } : null,
    items: summary.items.map(({ name, qty }) => ({ name, qty })),
  };
}
export type GuestOrderLinkSummary = ReturnType<typeof guestOrderLinkSummary> & { pickupDetails?: PrivatePickupDetails | null };

export function customerOrderStatus(order: Pick<CustomerOrderSummary, "status" | "fulfillment" | "cancelled">, locale: "es" | "en") {
  if (order.cancelled) return locale === "en" ? "Cancelled" : "Cancelado";
  const labels = locale === "en"
    ? ["Order received", "Preparing your order", order.fulfillment === "pickup" ? "Ready for pickup" : "Ready for delivery", "Out for delivery", order.fulfillment === "pickup" ? "Picked up" : "Delivered"]
    : ["Pedido recibido", "En preparación", order.fulfillment === "pickup" ? "Listo para retirar" : "Listo para entregar", "En camino", order.fulfillment === "pickup" ? "Retirado" : "Entregado"];
  return labels[order.status] || labels[0];
}

