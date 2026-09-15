import type { Order } from "./types";

/** Paid invoices need no polling once the order agrees. Voided invoices are terminal. */
export function invoiceNeedsSync(o: Pick<Order, "stripeInvoiceId" | "stripeInvoiceStatus" | "paymentStatus" | "cancelledAt">): boolean {
  if (!o.stripeInvoiceId || o.stripeInvoiceStatus === "void") return false;
  // Preserve closed orders, but still reveal a Stripe invoice that was paid later.
  if (o.cancelledAt || o.paymentStatus === "refunded") return o.stripeInvoiceStatus !== "paid";
  return o.stripeInvoiceStatus !== "paid" || o.paymentStatus !== "paid";
}

export const INVOICE_SYNC_BATCH = 10;
