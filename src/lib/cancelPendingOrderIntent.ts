import "server-only";
import { stripe } from "./stripe";

const REQUEST = { timeout: 10_000, maxNetworkRetries: 0 };

/** A failed edit must not leave an exposed payment secret for a changed amount.
 * Cancellation is terminal, so a retry can safely accept an already-canceled
 * intent even when the first response was lost. A paid/processing PI blocks. */
export async function cancelPendingOrderIntent(orderId: string, intentId: string): Promise<boolean> {
  try {
    const intent = await stripe.paymentIntents.cancel(intentId, {}, {
      ...REQUEST, idempotencyKey: `cancel-order-intent-${orderId}-${intentId}`,
    });
    return intent.id === intentId && intent.status === "canceled";
  } catch {
    try {
      const intent = await stripe.paymentIntents.retrieve(intentId, {}, REQUEST);
      return intent.id === intentId && intent.status === "canceled";
    } catch { return false; }
  }
}
