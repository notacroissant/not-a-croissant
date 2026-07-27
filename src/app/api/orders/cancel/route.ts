import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { stripe } from "@/lib/stripe";
import { sendEmail } from "@/lib/email";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Admin cancels an order. If it was already PAID, the cancellation also refunds:
 *   - card/wallet → real Stripe refund (money back to the card),
 *   - Zelle       → marked refunded; the money-back is coordinated by hand.
 * Unpaid orders just get cancelled. Notifies the customer (best-effort).
 */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let orderId = "";
  try {
    ({ orderId } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  orderId = String(orderId ?? "").trim();
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  const isOnline = order.paymentMethod === "card" || order.paymentMethod === "apple" || order.paymentMethod === "google";
  const wasPaid = order.paymentStatus === "paid";

  // Refund a paid order as part of the cancellation. If the Stripe refund fails,
  // abort the whole thing so we never leave a cancelled-but-not-refunded order.
  let refunded = false;
  if (wasPaid) {
    if (isOnline && order.stripePaymentIntentId) {
      try {
        await stripe.refunds.create({ payment_intent: order.stripePaymentIntentId });
      } catch (e) {
        console.error("[cancel] Stripe refund failed", e);
        return NextResponse.json(
          { error: "No se pudo reembolsar en Stripe. El pedido NO se canceló; probá de nuevo." },
          { status: 502 }
        );
      }
    }
    refunded = true; // card (refunded above) or Zelle (manual money-back)
  }

  await ref.update({
    cancelledAt: Date.now(),
    ...(refunded ? { paymentStatus: "refunded" as const } : {}),
  });

  if (order.customerEmail) {
    const amount = `$${(order.totalCents / 100).toFixed(2)}`;
    const body = refunded
      ? `<p style="margin:0 0 12px">Cancelamos tu pedido <b>${order.orderNum}</b> y procesamos el reembolso de <b>${amount}</b>.</p>
         <p style="margin:0">${isOnline ? "El importe volverá a tu método de pago en unos días hábiles." : "Coordinaremos la devolución por el mismo medio (Zelle)."} Gracias por tu comprensión. 🥐</p>`
      : `<p style="margin:0 0 12px">Cancelamos tu pedido <b>${order.orderNum}</b>.</p>
         <p style="margin:0">Ante cualquier duda, respondé este correo. Gracias por tu comprensión. 🥐</p>`;
    void sendEmail({
      to: order.customerEmail,
      subject: `Tu pedido ${order.orderNum} fue cancelado`,
      preview: refunded ? `Cancelamos y reembolsamos el pedido ${order.orderNum}.` : `Cancelamos el pedido ${order.orderNum}.`,
      body,
    });
  }

  return NextResponse.json({ ok: true, refunded });
}
