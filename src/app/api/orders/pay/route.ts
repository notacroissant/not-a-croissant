import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { stripe } from "@/lib/stripe";
import { cardFeeFor } from "@/lib/fees";
import { cancelPendingOrderIntent } from "@/lib/cancelPendingOrderIntent";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Pay for a delivery order after the obrador has confirmed the date. The customer
 * chooses card (Stripe PaymentIntent, confirmed by the webhook) or Zelle (then
 * uploads a receipt via /api/orders/zelle-proof). Owner-only.
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  // También por IP: crear cuentas en Firebase es gratis, así que un límite
  // que sólo mira la cuenta se salta sacando cuentas nuevas.
  const rlIp = await rateLimit(`pay-ip:${clientIp(req)}`, 40, 60 * 60 * 1000);
  if (!rlIp.ok) return tooManyRequests(rlIp.retryAfterSec);
  const rl = await rateLimit(`pay:${decoded.uid}`, 30, 60 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  let orderId: string;
  let method: string;
  try {
    const body = await req.json();
    orderId = String(body.orderId ?? "").trim();
    method = String(body.method ?? "").trim();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!orderId || orderId.includes("/")) return NextResponse.json({ error: "orderId inválido" }, { status: 400 });
  if (method !== "card" && method !== "zelle") {
    return NextResponse.json({ error: "Método inválido" }, { status: 400 });
  }

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  if (order.userId !== decoded.uid) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  if (order.checkoutMode === "zelle-link" && method !== "zelle") return NextResponse.json({ error: "Este pedido se paga por Zelle." }, { status: 400 });
  if (order.paymentStatus === "paid") return NextResponse.json({ ok: true, alreadyPaid: true });
  if (order.cancelledAt) return NextResponse.json({ error: "Este pedido fue cancelado." }, { status: 409 });
  if (order.paymentStatus === "refunded") return NextResponse.json({ error: "Este pedido fue reembolsado." }, { status: 409 });
  if (order.stripeInvoiceId) return NextResponse.json({ error: "Este pedido se paga desde su factura de Stripe." }, { status: 409 });
  // Delivery must have its date confirmed first; pickup can be paid anytime
  // (e.g. completing an abandoned checkout).
  if (order.fulfillment === "delivery" && !order.confirmedDate) {
    return NextResponse.json({ error: "Este pedido todavía no está habilitado para pagar." }, { status: 409 });
  }

  const priorFee = Number(order.cardFeeCents) || 0;

  // Never expose a second payable intent for the same reservation. Stripe
  // refuses cancellation once settled; in that case reconcile before retrying.
  if (order.stripePaymentIntentId) {
    if (!await cancelPendingOrderIntent(order.id, order.stripePaymentIntentId)) {
      return NextResponse.json({ error: "Hay un pago en curso. Actualiza el pedido para comprobarlo antes de volver a pagar." }, { status: 409 });
    }
  }
  const savePayment = (patch: Record<string, unknown>) => adminDb().runTransaction(async tx => {
    const latest = await tx.get(ref);
    const current = latest.data() as Order | undefined;
    if (!current || current.userId !== decoded.uid || current.cancelledAt ||
      current.paymentStatus === "paid" || current.paymentStatus === "refunded" ||
      current.stripePaymentIntentId !== order.stripePaymentIntentId ||
      current.stripeInvoiceId !== order.stripeInvoiceId || current.totalCents !== order.totalCents ||
      current.confirmedDate !== order.confirmedDate || current.paymentMethod !== order.paymentMethod) return false;
    tx.update(ref, patch);
    return true;
  });

  if (method === "zelle") {
    // Switching (back) to Zelle drops any card surcharge that was applied.
    const saved = await savePayment({
      paymentMethod: "zelle",
      stripePaymentIntentId: null,
      ...(priorFee > 0 ? { totalCents: order.totalCents - priorFee, cardFeeCents: 0 } : {}),
    });
    if (!saved) return NextResponse.json({ error: "El pedido cambió. Actualízalo antes de volver a pagar." }, { status: 409 });
    return NextResponse.json({ ok: true, method: "zelle", totalCents: order.totalCents - Math.max(0, priorFee), cardFeeCents: 0 });
  }

  // Card / wallet — create a PaymentIntent (the webhook flips paymentStatus to paid).
  // Optional card surcharge (config/store.cardFeePct) applies once, at pay time.
  const cfg = ((await adminDb().doc("config/store").get()).data() ?? {}) as Record<string, unknown>;
  const fee = priorFee > 0 ? 0 : cardFeeFor(order.totalCents, Number(cfg.cardFeePct) || 0);
  const amount = order.totalCents + fee;
  let preparedIntentId: string | null = null;
  try {
    const intent = await stripe.paymentIntents.create({
      amount,
      currency: "usd",
      automatic_payment_methods: { enabled: true },
      metadata: { orderId: order.id, orderNum: order.orderNum, userId: order.userId },
      receipt_email: order.customerEmail || undefined,
      description: `Not a Croissant ${order.orderNum}`,
    });
    preparedIntentId = intent.id;
    const saved = await savePayment({
      paymentMethod: "card",
      stripePaymentIntentId: intent.id,
      ...(fee > 0 ? { cardFeeCents: fee, totalCents: amount } : {}),
    });
    if (!saved) {
      // This secret has never left the server; no customer can confirm it.
      await stripe.paymentIntents.cancel(intent.id);
      preparedIntentId = null;
      return NextResponse.json({ error: "El pedido cambió. Actualízalo antes de volver a pagar." }, { status: 409 });
    }
    preparedIntentId = null;
    return NextResponse.json({ ok: true, method: "card", clientSecret: intent.client_secret, totalCents: amount, cardFeeCents: priorFee + fee });
  } catch (e) {
    if (preparedIntentId) {
      try { await stripe.paymentIntents.cancel(preparedIntentId); }
      catch (cleanupError) { console.error("[pay] Could not discard unexposed intent", cleanupError); }
    }
    console.error("[pay] Stripe PaymentIntent failed", e);
    const err = e as { code?: string; type?: string; message?: string };
    const detail = err.message || err.code || err.type || null;
    return NextResponse.json({ error: "No se pudo iniciar el pago", detail }, { status: 502 });
  }
}
