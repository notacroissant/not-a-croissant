import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { stripe } from "@/lib/stripe";
import { cobradoPorStripe } from "@/lib/orderPayment";
import { cancelOrderAndRestoreStock } from "@/lib/stock";
import { paymentIntentDeFactura } from "@/lib/stripeInvoice";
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
  if (!orderId || orderId.includes("/")) return NextResponse.json({ error: "orderId inválido" }, { status: 400 });

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };
  if (order.cancelledAt) return NextResponse.json({ ok: true, refunded: order.paymentStatus === "refunded" });

  const isOnline = cobradoPorStripe(order);
  const wasPaid = order.paymentStatus === "paid";

  // Refund a paid order as part of the cancellation. If the Stripe refund fails,
  // abort the whole thing so we never leave a cancelled-but-not-refunded order.
  let refunded = false;
  if (wasPaid) {
    if (isOnline) {
      // Una factura pagada no tiene PaymentIntent propio: el cargo cuelga del
      // pago de la factura. Sin esto, cancelar un pedido mayorista lo marcaba
      // «reembolsado» y le prometía al cliente por correo un dinero que nunca
      // salía de Stripe.
      const piId = order.stripePaymentIntentId ?? (await paymentIntentDeFactura(order.stripeInvoiceId));
      if (!piId) {
        return NextResponse.json(
          {
            error: `El pedido ${order.orderNum} se cobró por Stripe y no se pudo llegar al cargo para devolverlo. Reembólsalo desde el panel de Stripe y vuelve a cancelarlo.`,
          },
          { status: 409 }
        );
      }
      try {
        await stripe.refunds.create({ payment_intent: piId }, { idempotencyKey: `cancel-order-${orderId}-${piId}` });
      } catch (e) {
        console.error("[cancel] Stripe refund failed", e);
        return NextResponse.json(
          { error: "No se pudo reembolsar en Stripe. El pedido NO se canceló; prueba de nuevo." },
          { status: 502 }
        );
      }
    }
    refunded = true; // Stripe (reembolsado arriba) o Zelle/efectivo (a mano)
  }

  // Stop any pending card attempt before releasing its stock. A succeeded or
  // processing intent must be reconciled/refunded before cancellation retries.
  if (!wasPaid && order.paymentStatus !== "refunded" && order.stripePaymentIntentId) {
    try {
      await stripe.paymentIntents.cancel(order.stripePaymentIntentId, {}, { idempotencyKey: `cancel-order-intent-${orderId}-${order.stripePaymentIntentId}` });
    } catch {
      return NextResponse.json({ error: "Hay un pago de Stripe pendiente de comprobar. Actualiza el pago antes de cancelar." }, { status: 409 });
    }
  }
  // Open invoices can settle outside this page; void/reconcile them first.
  if (!wasPaid && order.paymentStatus !== "refunded" && order.stripeInvoiceId && order.stripeInvoiceStatus !== "void") {
    return NextResponse.json({ error: "Anula o comprueba la factura de Stripe antes de cancelar este pedido." }, { status: 409 });
  }
  const result = await cancelOrderAndRestoreStock(orderId, {
    refunded,
    canCancel: current => current.paymentStatus === order.paymentStatus &&
      current.stripePaymentIntentId === order.stripePaymentIntentId &&
      current.stripeInvoiceId === order.stripeInvoiceId &&
      current.totalCents === order.totalCents && current.refundedCents === order.refundedCents,
  });
  if (result.state === "missing") return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  if (result.state === "already-cancelled") return NextResponse.json({ ok: true, refunded: result.order.paymentStatus === "refunded" });
  if (result.state === "changed") return NextResponse.json({ error: "El pago o el pedido cambió durante la cancelación. Actualiza el pedido antes de volver a intentarlo." }, { status: 409 });

  // Lo que vuelve es lo que el cliente tiene PUESTO —lo cobrado menos lo ya
  // devuelto—, que es exactamente lo que Stripe reembolsa sin monto. En un
  // pedido editado eso ya no es totalCents, y el correo le prometía al cliente
  // una cifra distinta de la que le llegaba a la tarjeta.
  const vueltoCents = netPaidCents(order);
  if (order.customerEmail) {
    const mail = orderCancelledEmail(order.orderNum, refunded ? vueltoCents : null, isOnline, order.locale);
    await sendEmail({ orderId: order.id, to: order.customerEmail, ...mail });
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
  sincronizarEntregaEnSegundoPlano(result.order as never);

  return NextResponse.json({ ok: true, refunded });
}
