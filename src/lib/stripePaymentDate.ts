import "server-only";
import type Stripe from "stripe";
import { stripe } from "./stripe";

/** A PaymentIntent can exist for days before payment; use its successful charge. */
export async function stripePaymentDate(intent: Stripe.PaymentIntent): Promise<number | null> {
  try {
    const charge = typeof intent.latest_charge === "string"
      ? await stripe.charges.retrieve(intent.latest_charge, {}, { timeout: 10_000, maxNetworkRetries: 0 })
      : intent.latest_charge;
    return charge?.paid && charge.status === "succeeded" && typeof charge.created === "number" ? charge.created * 1000 : null;
  } catch {
    return null;
  }
}
