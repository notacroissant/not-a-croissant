import type { Order } from "./types";

/** Recover old paid invoices too, until their actual settlement source is known. */
export function invoiceNeedsSync(o: Pick<Order, "stripeInvoiceId" | "stripeInvoiceStatus" | "stripeInvoicePaymentSource" | "paymentStatus" | "cancelledAt">): boolean {
  if (!o.stripeInvoiceId || o.stripeInvoiceStatus === "void") return false;
  const sourceKnown = o.stripeInvoicePaymentSource === "stripe" || o.stripeInvoicePaymentSource === "external";
  // Closed orders still need payment-source/fee metadata. Synchronization must
  // preserve their closed state while recovering that historical information.
  if (o.cancelledAt || o.paymentStatus === "refunded") return o.stripeInvoiceStatus !== "paid" || !sourceKnown;
  return o.stripeInvoiceStatus !== "paid" || o.paymentStatus !== "paid" ||
    !sourceKnown;
}

export const INVOICE_SYNC_BATCH = 10;
