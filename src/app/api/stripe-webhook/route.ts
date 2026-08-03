import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripe } from "@/lib/stripe";
import { adminDb } from "@/lib/firebase/admin";
import { notifyError } from "@/lib/notifyError";
import { webhookMayApply } from "@/lib/payments";
import type { PaymentStatus } from "@/lib/types";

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

/**
 * Find the order this PaymentIntent belongs to, or null. Returning null (instead
 * of writing anyway) is the point: a `set(..., {merge:true})` on a missing id
 * CREATES the document, which used to conjure phantom orders in the panel out of
 * a stale or hand-made PaymentIntent.
 */
async function findOrderRef(
  db: FirebaseFirestore.Firestore,
  pi: Stripe.PaymentIntent
): Promise<FirebaseFirestore.DocumentReference | null> {
  const orderId = pi.metadata?.orderId;
  if (orderId) {
    const ref = db.doc(`orders/${orderId}`);
    if ((await ref.get()).exists) return ref;
  }
  // Fallback: locate the order by stored PaymentIntent id.
  const snap = await db.collection("orders").where("stripePaymentIntentId", "==", pi.id).limit(1).get();
  return snap.empty ? null : snap.docs[0].ref;
}

async function updateOrderPayment(pi: Stripe.PaymentIntent, status: "paid" | "failed") {
  const db = adminDb();
  const ref = await findOrderRef(db, pi);
  if (!ref) {
    console.error("[webhook] no order for PaymentIntent", pi.id, pi.metadata?.orderId ?? "(no metadata)");
    return;
  }

  const fee = status === "paid" ? await stripeFeeOf(pi) : null;

  // Stripe retries and can deliver events out of order, so the decision has to
  // be made against the state stored right now, inside a transaction.
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const current = snap.data()?.paymentStatus as PaymentStatus | undefined;

    if (!webhookMayApply(current, status)) {
      // Already paid (or refunded): don't touch the status, but do fill in the
      // fee if the earlier write couldn't read it.
      if (status === "paid" && fee !== null && typeof snap.data()?.stripeFeeCents !== "number") {
        tx.update(ref, { stripeFeeCents: fee });
      }
      return;
    }

    const patch: Record<string, unknown> = { paymentStatus: status, stripePaymentIntentId: pi.id };
    if (fee !== null) patch.stripeFeeCents = fee;
    tx.update(ref, patch);
  });
}

/**
 * The exact cents Stripe kept on this charge, read off the balance transaction.
 * Best-effort: the panel estimates 2.9% + 30¢ when this comes back null, so a
 * failure here must never block marking the order paid.
 */
async function stripeFeeOf(pi: Stripe.PaymentIntent): Promise<number | null> {
  try {
    const chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id;
    if (!chargeId) return null;
    const charge = await stripe.charges.retrieve(chargeId, { expand: ["balance_transaction"] });
    const bt = charge.balance_transaction;
    if (!bt || typeof bt === "string") return null;
    return typeof bt.fee === "number" ? bt.fee : null;
  } catch (e) {
    console.error("[webhook] could not read Stripe fee", e);
    return null;
  }
}
