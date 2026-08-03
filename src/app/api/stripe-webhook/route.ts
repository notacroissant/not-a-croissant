import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { adminDb } from "@/lib/firebase/admin";
import { notifyError } from "@/lib/notifyError";

export const runtime = "nodejs";

/**
 * Stripe webhook. On `payment_intent.succeeded`, flip the linked order to paid.
 * Requires the raw request body for signature verification.
 */
export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !secret) {
    return NextResponse.json({ error: "Webhook no configurado" }, { status: 400 });
  }

  const rawBody = await req.text();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, sig, secret);
  } catch (err) {
    console.error("[webhook] signature verification failed", err);
    return NextResponse.json({ error: "Firma inválida" }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "payment_intent.succeeded": {
        const pi = event.data.object as Stripe.PaymentIntent;
        await updateOrderPayment(pi, "paid");
        break;
      }
      case "payment_intent.payment_failed": {
        const pi = event.data.object as Stripe.PaymentIntent;
        await updateOrderPayment(pi, "failed");
        break;
      }
      default:
        break;
    }
  } catch (e) {
    // A failed webhook can mean a customer paid without the order flipping to
    // paid — the owner should hear about it immediately.
    void notifyError("Stripe webhook (registrar pago)", e);
    return NextResponse.json({ error: "Error procesando el evento" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}

async function updateOrderPayment(pi: Stripe.PaymentIntent, status: "paid" | "failed") {
  const db = adminDb();
  const orderId = pi.metadata?.orderId;
  if (orderId) {
    await db.doc(`orders/${orderId}`).set(
      { paymentStatus: status, stripePaymentIntentId: pi.id },
      { merge: true }
    );
    return;
  }
  // Fallback: locate the order by stored PaymentIntent id.
  const snap = await db
    .collection("orders")
    .where("stripePaymentIntentId", "==", pi.id)
    .limit(1)
    .get();
  if (!snap.empty) {
    await snap.docs[0].ref.set({ paymentStatus: status }, { merge: true });
  }
}
