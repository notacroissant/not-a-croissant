import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { stripe } from "@/lib/stripe";
import { sendEmail } from "@/lib/email";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Admin refunds an order. Card/wallet payments are refunded via Stripe; Zelle
 * (offline) is just marked refunded (the actual money-back is done by hand).
 * Sets paymentStatus="refunded" and notifies the customer.
 */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let orderId = "";
  let rawAmount: unknown;
  try {
    ({ orderId, amountCents: rawAmount } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  orderId = String(orderId ?? "").trim();
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  if (order.paymentStatus === "refunded") {
    return NextResponse.json({ ok: true, alreadyRefunded: true });
  }

  // How much has already been refunded, and how much is left.
  const alreadyRefunded = Math.max(0, Math.floor(Number(order.refundedCents) || 0));
  const remaining = Math.max(0, order.totalCents - alreadyRefunded);
  if (remaining <= 0) {
    return NextResponse.json({ ok: true, alreadyRefunded: true });
  }

  // Optional partial amount; default to the full remaining. Clamp to [1, remaining].
  const parsed = Math.floor(Number(rawAmount));
  const amountCents = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, remaining) : remaining;
  const isPartial = amountCents < remaining;

  const isOnline = order.paymentMethod === "card" || order.paymentMethod === "apple" || order.paymentMethod === "google";
  if (isOnline && order.stripePaymentIntentId) {
    try {
      await stripe.refunds.create({ payment_intent: order.stripePaymentIntentId, amount: amountCents });
    } catch (e) {
      console.error("[refund] Stripe refund failed", e);
      return NextResponse.json({ error: "No se pudo reembolsar en Stripe" }, { status: 502 });
    }
  }

  const refundedCents = alreadyRefunded + amountCents;
  const fullyRefunded = refundedCents >= order.totalCents;
  await ref.update({
    refundedCents,
    // Only flip the payment status once the whole order is covered.
    ...(fullyRefunded ? { paymentStatus: "refunded" } : {}),
  });

  if (order.customerEmail) {
    void sendEmail({
      to: order.customerEmail,
      subject: `Reembolso de tu pedido ${order.orderNum}`,
      preview: `Procesamos un reembolso del pedido ${order.orderNum}.`,
      body: `<p style="margin:0 0 12px">Procesamos ${isPartial ? "un reembolso parcial" : "el reembolso"} de tu pedido <b>${order.orderNum}</b> por <b>$${(amountCents / 100).toFixed(2)}</b>.</p>
        <p style="margin:0">${isOnline ? "El importe volverá a tu método de pago en unos días hábiles." : "Coordinaremos la devolución por el mismo medio de pago."} Gracias 🥐</p>`,
    });
  }

  return NextResponse.json({ ok: true, refundedCents, fullyRefunded });
}
