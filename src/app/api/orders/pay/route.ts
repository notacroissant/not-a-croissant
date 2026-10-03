import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { stripe } from "@/lib/stripe";
import { cardFeeFor } from "@/lib/fees";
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

  let orderId = "";
  let method = "";
  try {
    const body = await req.json();
    orderId = String(body.orderId ?? "").trim();
    method = String(body.method ?? "").trim();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });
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
  // Delivery must have its date confirmed first; pickup can be paid anytime
  // (e.g. completing an abandoned checkout).
  if (order.fulfillment === "delivery" && !order.confirmedDate) {
    return NextResponse.json({ error: "Este pedido todavía no está habilitado para pagar." }, { status: 409 });
  }

  const priorFee = Number(order.cardFeeCents) || 0;

  if (method === "zelle") {
    // Switching (back) to Zelle drops any card surcharge that was applied.
    await ref.update({
      paymentMethod: "zelle",
      ...(priorFee > 0 ? { totalCents: order.totalCents - priorFee, cardFeeCents: 0 } : {}),
    });
    return NextResponse.json({ ok: true, method: "zelle" });
  }

  // Card / wallet — create a PaymentIntent (the webhook flips paymentStatus to paid).
  // Optional card surcharge (config/store.cardFeePct) applies once, at pay time.
  const cfg = ((await adminDb().doc("config/store").get()).data() ?? {}) as Record<string, unknown>;
  const fee = priorFee > 0 ? 0 : cardFeeFor(order.totalCents, Number(cfg.cardFeePct) || 0);
  const amount = order.totalCents + fee;
  try {
    const intent = await stripe.paymentIntents.create({
      amount,
      currency: "usd",
      automatic_payment_methods: { enabled: true },
      metadata: { orderId: order.id, orderNum: order.orderNum, userId: order.userId },
      receipt_email: order.customerEmail || undefined,
      description: `Not a Croissant ${order.orderNum}`,
    });
    await ref.update({
      paymentMethod: "card",
      stripePaymentIntentId: intent.id,
      ...(fee > 0 ? { cardFeeCents: fee, totalCents: amount } : {}),
    });
    return NextResponse.json({ ok: true, method: "card", clientSecret: intent.client_secret });
  } catch (e) {
    console.error("[pay] Stripe PaymentIntent failed", e);
    const err = e as { code?: string; type?: string; message?: string };
    const detail = err.message || err.code || err.type || null;
    return NextResponse.json({ error: "No se pudo iniciar el pago", detail }, { status: 502 });
  }
}
