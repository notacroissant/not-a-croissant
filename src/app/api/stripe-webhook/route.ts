import { queueOrderWhatsapp } from "@/lib/orderWhatsapp";
import { notifyAdminPayment } from "@/lib/paymentPush";
import { queueOrderEmail, dispatchOrderEmail } from "@/lib/orderEmailEvents";
import { sendOrderNotification } from "@/lib/orderNotifications";
import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { stripePaymentDate } from "@/lib/stripePaymentDate";
import { stripe } from "@/lib/stripe";
import { adminDb } from "@/lib/firebase/admin";
import { notifyError } from "@/lib/notifyError";
import { cobroCubreElPedido, faltaPorCobrar, webhookMayApply } from "@/lib/payments";
import { stripeFeeOf } from "@/lib/stripeInvoice";
import { syncStripeInvoice, syncInvoiceForPaymentIntent } from "@/lib/stripeInvoiceSync";
import { prepareFirstPayment } from "@/lib/referralServer";
import type { Order, PaymentStatus } from "@/lib/types";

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
        await updateOrderPayment(pi, "paid", event.created * 1000);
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
      case "invoice.paid":
      case "invoice.payment_succeeded":
      case "invoice.payment_failed":
      case "invoice.updated":
      case "invoice.finalized":
      case "invoice.sent":
      case "invoice.voided":
      case "invoice.marked_uncollectible": {
        const invoice = event.data.object as Stripe.Invoice;
        if (!invoice.id) throw new Error("Evento de factura sin identificador");
        await syncStripeInvoice(invoice.id, { paymentFailed: event.type === "invoice.payment_failed" });
        break;
      }
      default:
        break;
    }
  } catch (e) {
    // A failed webhook can mean a customer paid without the order flipping to
    // paid — the owner should hear about it immediately.
    await notifyError("Stripe webhook (registrar pago)", e);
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

async function updateOrderPayment(pi: Stripe.PaymentIntent, status: "paid" | "failed", eventPaidAt?: number) {
  const db = adminDb();
  const ref = await findOrderRef(db, pi);
  if (!ref) {
    // Invoice payments carry their order link on the invoice, not always on the intent.
    // This also recovers payments when the endpoint only subscribes to PaymentIntent events.
    if (!await syncInvoiceForPaymentIntent(pi.id)) console.info("[webhook] no order for PaymentIntent", pi.id);
    return;
  }

  const fee = status === "paid" ? await stripeFeeOf(pi) : null;
  const fallbackDate = eventPaidAt && Number.isFinite(eventPaidAt) && eventPaidAt > 0 ? eventPaidAt : null;
  const paidAt = status === "paid" ? (await stripePaymentDate(pi)) ?? fallbackDate : null;

  // Stripe retries and can deliver events out of order, so the decision has to
  // be made against the state stored right now, inside a transaction.
  const insufficient = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const current = snap.data()?.paymentStatus as PaymentStatus | undefined;
    // A delayed failure from a cancelled/replaced intent cannot undo a method change.
    if (status === "failed" && snap.data()?.stripePaymentIntentId !== pi.id) return;
    // A real partial payment also ends first-payment eligibility. Recording it
    // does not mean that the current order's full balance has been settled.
    if (status === "paid" && pi.currency === "usd" && Number.isSafeInteger(pi.amount_received) && pi.amount_received > 0) {
      const applyFirstPayment = await prepareFirstPayment(tx, { ...snap.data(), id: snap.id }, {
        amountCents: pi.amount_received, paidAt, source: "stripe",
      });
      applyFirstPayment();
    }

    if (!webhookMayApply(current, status)) {
      // Already paid (or refunded): don't touch the status, but do fill in the
      // fee if the earlier write couldn't read it.
      const missing: Record<string, unknown> = {};
      if (status === "paid" && fee !== null && typeof snap.data()?.stripeFeeCents !== "number") missing.stripeFeeCents = fee;
      if (status === "paid" && paidAt && !snap.data()?.paidAt && snap.data()?.stripePaymentIntentId === pi.id) Object.assign(missing, { paidAt, paidAtSource: "stripe" });
      if (Object.keys(missing).length) tx.update(ref, missing);
      return;
    }

    const patch: Record<string, unknown> = { stripePaymentIntentId: pi.id };
    if (fee !== null) patch.stripeFeeCents = fee;

    // Cuánto entró DE VERDAD, contra lo que cuesta el pedido AHORA.
    //
    // Sin esta comparación bastaba con dejar un pedido barato sin pagar, pedir
    // por teléfono que le agregaran veinte docenas, y confirmar después el cobro
    // viejo: el pedido crecía a $630 y el webhook lo daba por pagado con $30,
    // porque sólo miraba el id.
    const total = Number(snap.data()?.totalCents) || 0;
    const recibido = pi.currency === "usd" && Number.isSafeInteger(pi.amount_received) ? pi.amount_received : 0;
    if (status === "paid" && !cobroCubreElPedido(recibido, total)) {
      const falta = faltaPorCobrar(recibido, total);
      // NO se marca pagado: se anota lo que falta y se avisa. Un pedido que dice
      // "pagado" con dinero de menos es peor que uno que sigue pendiente.
      patch.balanceDueCents = falta;
      tx.update(ref, patch);
      const num = String(snap.data()?.orderNum ?? ref.id);
      console.warn(`[webhook] cobro insuficiente en ${num}: entraron ${recibido} de ${total}`);
      return { num, recibido, total, falta };
    }

    patch.paymentStatus = status;
    if (status === "paid") {
      Object.assign(patch, { paidAt, paidAtSource: paidAt ? "stripe" : null, balanceDueCents: 0 });
      queueOrderWhatsapp(tx, { ...snap.data(), id: ref.id } as Order, { ...snap.data(), ...patch, id: ref.id } as Order);
      queueOrderEmail(tx, { ...snap.data(), id: ref.id } as Order, "payment-confirmed");
    }
    tx.update(ref, patch);
  });
  if (insufficient) await notifyError(
    "Cobro insuficiente",
    new Error(`El pedido ${insufficient.num} recibió ${(insufficient.recibido / 100).toFixed(2)} y cuesta ${(insufficient.total / 100).toFixed(2)}. NO se marcó pagado; faltan ${(insufficient.falta / 100).toFixed(2)}.`)
  );
  if (status === "paid") { await dispatchOrderEmail(ref.id, "payment-confirmed"); await notifyAdminPayment(ref.id); await sendOrderNotification(ref.id, "payment-confirmed"); }
}


