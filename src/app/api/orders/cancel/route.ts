import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { stripe } from "@/lib/stripe";
import { sendEmail, orderCancelledEmail } from "@/lib/email";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";
import { netPaidCents } from "@/lib/orderEdit";
import type { Order } from "@/lib/types";

import { sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";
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
          { error: "No se pudo reembolsar en Stripe. El pedido NO se canceló; prueba de nuevo." },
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

  // Lo que vuelve es lo que el cliente tiene PUESTO —lo cobrado menos lo ya
  // devuelto—, que es exactamente lo que Stripe reembolsa sin monto. En un
  // pedido editado eso ya no es totalCents, y el correo le prometía al cliente
  // una cifra distinta de la que le llegaba a la tarjeta.
  const vueltoCents = netPaidCents(order);
  if (order.customerEmail) {
    const mail = orderCancelledEmail(order.orderNum, refunded ? vueltoCents : null, isOnline, order.locale);
    void sendEmail({ to: order.customerEmail, ...mail });
  }

  // Always flagged: cancelling kills a sale and may move money back.
  await auditLog({
    action: "order.cancel",
    actor: actorFrom(decoded),
    summary: `Canceló el pedido ${order.orderNum} (${fmtCents(order.totalCents)}) ${
      refunded ? `con reembolso de ${fmtCents(vueltoCents)}` : "sin reembolso"
    }`,
    meta: {
      orderId,
      orderNum: order.orderNum,
      totalCents: order.totalCents,
      refunded,
      refundedCents: refunded ? vueltoCents : 0,
    },
    flagged: true,
  });

  // El evento del calendario se borra. Un evento que sigue ahí después de
  // cancelar es una salida que alguien puede hacer.
  sincronizarEntregaEnSegundoPlano({ ...order, cancelledAt: Date.now() } as never);

  return NextResponse.json({ ok: true, refunded });
}
