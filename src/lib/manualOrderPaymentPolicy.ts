import type { Order } from "./types";
import { validContactPhone } from "./contactPhone";

export function manualPaymentBlocker(order: Order) {
  if (order.source !== "manual" || order.userId !== "manual" || order.cancelledAt || order.status >= 3 ||
    !["pending", "failed"].includes(order.paymentStatus)) return "closed";
  if (order.zelleProofUrl || order.zelleMarkedSentAt || (order.chargedCents ?? 0) > 0 || (order.balanceDueCents ?? 0) > 0 ||
    order.refundOperation && order.refundOperation.status !== "completed") return "review";
  if (order.stripeInvoiceId && order.stripeInvoiceStatus !== "void") return "invoice";
  if (!validContactPhone(order.customerPhone)) return "phone";
  if (order.fulfillment === "delivery" && !order.confirmedDate) return "date";
  if (!Number.isSafeInteger(order.totalCents) || order.totalCents <= 0) return "amount";
  return null;
}
