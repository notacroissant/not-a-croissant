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
      // Las facturas que el panel manda por Stripe (/api/admin/orders/invoice).
      // Sin esto, el obrador tendría que entrar a Stripe a mirar quién pagó y
      // marcar el pedido a mano — que es exactamente lo que la factura desde el
      // panel venía a quitarle.
      case "invoice.paid": {
        await updateOrderInvoice(event.data.object as Stripe.Invoice, "paid");
        break;
      }
      case "invoice.payment_failed": {
        await updateOrderInvoice(event.data.object as Stripe.Invoice, "failed");
        break;
      }
      // No mueven el pago: sólo dejan el pedido diciendo la verdad sobre en qué
      // quedó su factura.
      case "invoice.finalized":
      case "invoice.sent":
      case "invoice.voided":
      case "invoice.marked_uncollectible": {
        await updateOrderInvoice(event.data.object as Stripe.Invoice, null);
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
 * Un evento de factura: deja el estado en el pedido y, si se pagó, lo marca
 * pagado con la comisión real que se quedó Stripe.
 *
 * El pedido se busca por `metadata.orderId` —que la ruta de facturación graba
 * siempre— y, si no, por el id de la factura guardado. Nunca se escribe a
 * ciegas: una factura hecha a mano en el panel de Stripe no debe conjurar un
 * pedido que no existe (el mismo cuidado que findOrderRef).
 */
async function updateOrderInvoice(inv: Stripe.Invoice, pago: "paid" | "failed" | null) {
  const db = adminDb();
  let ref: FirebaseFirestore.DocumentReference | null = null;

  const orderId = inv.metadata?.orderId;
  if (orderId) {
    const candidate = db.doc(`orders/${orderId}`);
    if ((await candidate.get()).exists) ref = candidate;
  }
  if (!ref && inv.id) {
    const snap = await db.collection("orders").where("stripeInvoiceId", "==", inv.id).limit(1).get();
    if (!snap.empty) ref = snap.docs[0].ref;
  }
  if (!ref) {
    // Normal: son las facturas que el obrador hace a mano en Stripe, que no
    // tienen pedido en la aplicación. No es un error.
    console.info("[webhook] factura sin pedido en la app", inv.id);
    return;
  }

  const fee = pago === "paid" ? await invoiceFeeOf(inv) : null;

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;

    const patch: Record<string, unknown> = {
      stripeInvoiceStatus: inv.status ?? null,
      stripeInvoiceUrl: inv.hosted_invoice_url ?? snap.data()?.stripeInvoiceUrl ?? null,
    };

    if (pago) {
      const current = snap.data()?.paymentStatus as PaymentStatus | undefined;
      if (webhookMayApply(current, pago)) {
        patch.paymentStatus = pago;
        // Una factura pagada salda la diferencia por cobrar que la edición
        // hubiera anotado: si no, el pedido seguiría pidiendo dinero que ya
        // entró.
        if (pago === "paid") patch.balanceDueCents = 0;
      }
      if (pago === "paid" && fee !== null && typeof snap.data()?.stripeFeeCents !== "number") {
        patch.stripeFeeCents = fee;
      }
    }

    tx.update(ref, patch);
  });
}

/** Lo que Stripe se quedó de una factura pagada, siguiendo el hilo hasta el cargo. */
async function invoiceFeeOf(inv: Stripe.Invoice): Promise<number | null> {
  try {
    if (!inv.id) return null;
    // En esta versión de la API el cargo no cuelga de la factura: se llega por
    // el pago, y de ahí al PaymentIntent.
    const pagos = await stripe.invoicePayments.list({ invoice: inv.id, limit: 1 });
    const pago = pagos.data[0]?.payment;
    const piId =
      typeof pago?.payment_intent === "string" ? pago.payment_intent : pago?.payment_intent?.id;
    if (!piId) return null;
    const pi = await stripe.paymentIntents.retrieve(piId);
    return await stripeFeeOf(pi);
  } catch (e) {
    console.error("[webhook] no se pudo leer la comisión de la factura", e);
    return null;
  }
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
