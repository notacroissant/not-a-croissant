import type { PaymentStatus } from "./types";

/**
 * Which payment-status moves a Stripe webhook is allowed to make.
 *
 * Stripe retries and can deliver events out of order, so the webhook can't just
 * write whatever the latest event says: a `payment_failed` that arrives late
 * would mark an order the customer already paid as failed, and money would look
 * missing. A payment only ever moves FORWARD out of "pending" here; anything
 * else is a no-op. Refunds are recorded by /api/orders/refund, never by an event.
 */
export function webhookMayApply(current: PaymentStatus | undefined, next: "paid" | "failed"): boolean {
  // A brand-new/unknown state is treated as pending — the order was just created.
  const from = current ?? "pending";
  if (from === "paid" || from === "refunded") return false;
  // "failed" is not terminal: the customer can retry and succeed.
  if (from === "failed") return next === "paid";
  return from === "pending";
}
