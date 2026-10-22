import { queueOrderWhatsapp } from "@/lib/orderWhatsapp";
import { notifyAdminPayment } from "@/lib/paymentPush";
import { queueOrderEmail, dispatchOrderEmail } from "@/lib/orderEmailEvents";
import { sendOrderNotification } from "@/lib/orderNotifications";
import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { syncStripeInvoice } from "@/lib/stripeInvoiceSync";
import { stripe } from "@/lib/stripe";
import { stripePaymentDate } from "@/lib/stripePaymentDate";
import { cobroCubreElPedido, faltaPorCobrar } from "@/lib/payments";
import { notifyError } from "@/lib/notifyError";
import { prepareFirstPayment } from "@/lib/referralServer";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Payment safety net: the customer's browser calls this when it lands back on the
 * confirmation screen after paying. We ask STRIPE directly whether the order's
 * PaymentIntent succeeded and flip the order to "paid" — so a missed or delayed
 * webhook never leaves a genuinely-paid order stuck as "pending". Idempotent and
 * owner-only. The webhook remains the primary path; this only closes the gap.
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  // También por IP: crear cuentas en Firebase es gratis, así que un límite
  // que sólo mira la cuenta se salta sacando cuentas nuevas.
  const rlIp = await rateLimit(`confirm-payment-ip:${clientIp(req)}`, 80, 60 * 60 * 1000);
  if (!rlIp.ok) return tooManyRequests(rlIp.retryAfterSec);
  const rl = await rateLimit(`confirm-payment:${decoded.uid}`, 60, 60 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  let orderId: string;
  try {
    const body = await req.json();
    orderId = String(body.orderId ?? "").trim();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  if (order.userId !== decoded.uid) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  if (order.paymentStatus === "paid") {
    await dispatchOrderEmail(order.id, "payment-confirmed");
    return NextResponse.json({ ok: true, paid: true });
  }
  if (order.cancelledAt || order.paymentStatus === "refunded") return NextResponse.json({ ok: true, paid: false });
  if (order.stripeInvoiceId) {
    try {
      const result = await syncStripeInvoice(order.stripeInvoiceId, { orderId });
      if (result.paid || !order.stripePaymentIntentId) return NextResponse.json({ ok: true, paid: result.paid });
      // A void/unpaid invoice can coexist with a later direct card payment.
      // Keep the original PaymentIntent recovery path available for that payment.
    } catch (e) {
      console.error("[confirm-payment] invoice lookup failed", (e as Error).message);
      if (!order.stripePaymentIntentId) return NextResponse.json({ error: "No se pudo verificar la factura" }, { status: 502 });
    }
  }
  // Nothing to reconcile (Zelle, or a delivery reservation not yet paid).
  if (!order.stripePaymentIntentId) return NextResponse.json({ ok: true, paid: false });

  let succeeded: boolean;
  let recibido = 0;
  let confirmedCents = 0;
  let paidAt: number | null = null;
  try {
    const intent = await stripe.paymentIntents.retrieve(order.stripePaymentIntentId);
    succeeded = intent.status === "succeeded";
    recibido = intent.id === order.stripePaymentIntentId && intent.currency === "usd" && Number.isSafeInteger(intent.amount_received) ? intent.amount_received : 0;
    if (succeeded && recibido > 0) confirmedCents = recibido;
    if (succeeded) paidAt = await stripePaymentDate(intent);
  } catch (e) {
    console.error("[confirm-payment] retrieve failed", e);
    return NextResponse.json({ error: "No se pudo verificar el pago" }, { status: 502 });
  }

  if (!succeeded) return NextResponse.json({ ok: true, paid: false });

  // Re-read the current amount, ownership and state together with the update.
  // A cancellation, refund or edit may have happened during the Stripe request.
  const result = await adminDb().runTransaction(async (tx) => {
    const current = (await tx.get(ref)).data();
    if (!current || current.userId !== decoded.uid) return { paid: false, flipped: false };
    if (current.stripePaymentIntentId !== order.stripePaymentIntentId) return { paid: !current.cancelledAt && current.paymentStatus === "paid", flipped: false };
    const applyFirstPayment = await prepareFirstPayment(tx, { ...current, id: ref.id }, {
      amountCents: confirmedCents, paidAt, source: "stripe",
    });
    applyFirstPayment();
    // Money received remains part of the customer's history even if a
    // cancellation/refund raced this lookup. Never reopen the closed order.
    if (current.cancelledAt || current.paymentStatus === "refunded") return { paid: false, flipped: false };
    if (current.paymentStatus === "paid") return { paid: true, flipped: false };
    const totalCents = Number(current.totalCents);
    if (!cobroCubreElPedido(recibido, totalCents)) {
      const faltanCents = faltaPorCobrar(recibido, totalCents);
      tx.update(ref, { balanceDueCents: faltanCents });
      return { paid: false, flipped: false, faltanCents };
    }
    tx.update(ref, { paymentStatus: "paid", paidAt, paidAtSource: paidAt ? "stripe" : null, balanceDueCents: 0 });
    queueOrderWhatsapp(tx, { ...current, id: ref.id } as Order, { ...current, id: ref.id, paymentStatus: "paid", paidAt, paidAtSource: paidAt ? "stripe" : null, balanceDueCents: 0 } as Order);
    queueOrderEmail(tx, { ...current, id: ref.id } as Order, "payment-confirmed");
    return { paid: true, flipped: true, totalCents };
  });
  if (result.faltanCents) {
    await notifyError(
      "Cobro insuficiente",
      new Error(`El pedido ${order.orderNum} recibió ${(recibido / 100).toFixed(2)}. NO se marcó pagado; faltan ${(result.faltanCents / 100).toFixed(2)}.`)
    );
  }
  if (result.paid) await dispatchOrderEmail(order.id, "payment-confirmed");
  if (result.flipped) {
    await notifyAdminPayment(order.id);
    await sendOrderNotification(order.id, "payment-confirmed");
  }

  return NextResponse.json({ ok: true, paid: result.paid, ...(result.faltanCents ? { faltanCents: result.faltanCents } : {}) });
}


