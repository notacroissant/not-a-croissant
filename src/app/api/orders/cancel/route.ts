import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { cancelPendingOrderIntent } from "@/lib/cancelPendingOrderIntent";
import { cancelOrderAndRestoreStock } from "@/lib/stock";
import { sameRefundPayment } from "@/lib/orderRefundPayment";
import { settleOrderRefund } from "@/lib/orderRefundOperation";
import { sendEmail, orderCancelledEmail } from "@/lib/email";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";
import { netPaidCents } from "@/lib/orderEdit";
import { CANCELLATION_REASON_MAX_LENGTH } from "@/lib/orderCancellation";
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

  let orderId: string;
  let expectedRefundedCents: unknown;
  let rawReason: unknown;
  try {
    ({ orderId, expectedRefundedCents, cancellationReason: rawReason } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  orderId = String(orderId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) return NextResponse.json({ error: "orderId inválido" }, { status: 400 });

  if (typeof expectedRefundedCents !== "number" || !Number.isSafeInteger(expectedRefundedCents) || expectedRefundedCents < 0) {
    return NextResponse.json({ error: "Actualiza la pantalla del pedido antes de cancelar; falta comprobar el saldo que estás viendo." }, { status: 400 });
  }

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };
  if (order.cancelledAt) return NextResponse.json({ ok: true, refunded: order.paymentStatus === "refunded" });

  const cancellationReason = typeof rawReason === "string" ? rawReason.trim() : "";
  if (!cancellationReason || cancellationReason.length > CANCELLATION_REASON_MAX_LENGTH) {
    return NextResponse.json({ error: `Escribe el motivo que recibirá el cliente (máximo ${CANCELLATION_REASON_MAX_LENGTH} caracteres).` }, { status: 400 });
  }

  let isOnline = false;
  const wasPaid = order.paymentStatus === "paid";

  let refunded = false;
  let cancelledOrder: Order;
  let operationId: string | null = null;
  let stripeRefundId: string | null = null;
  if (wasPaid) {
    const resolution = await settleOrderRefund(order, { kind: "cancel", expectedRefundedCents, cancellationReason });
    if (!resolution.ok) return NextResponse.json({ error: resolution.error, pending: !!resolution.pending }, { status: resolution.status });
    if (!resolution.applied) return NextResponse.json({ ok: true, refunded: resolution.order.paymentStatus === "refunded", alreadyApplied: true });
    refunded = true;
    isOnline = resolution.operation.source === "stripe";
    operationId = resolution.operation.id;
    stripeRefundId = resolution.operation.stripeRefundId ?? null;
    cancelledOrder = resolution.order;
  } else {
    if ((order.refundedCents ?? 0) !== expectedRefundedCents) return NextResponse.json({ error: "El saldo del pedido cambió. Actualiza el pedido antes de cancelar." }, { status: 409 });
    if (order.refundOperation && order.refundOperation.status !== "completed") return NextResponse.json({ error: "Hay una devolución pendiente. Termina esa misma acción antes de cancelar." }, { status: 409 });
    // A pending charge must be stopped before stock is released. An invoice
    // still open in Stripe needs reconciliation before cancellation.
    if (order.paymentStatus !== "refunded" && order.stripePaymentIntentId) {
      if (!await cancelPendingOrderIntent(orderId, order.stripePaymentIntentId)) {
        return NextResponse.json({ error: "Hay un pago de Stripe pendiente de comprobar. Actualiza el pago antes de cancelar." }, { status: 409 });
      }
    }
    if (order.paymentStatus !== "refunded" && order.stripeInvoiceId && order.stripeInvoiceStatus !== "void") {
      return NextResponse.json({ error: "Anula o comprueba la factura de Stripe antes de cancelar este pedido." }, { status: 409 });
    }
    const result = await cancelOrderAndRestoreStock(orderId, {
      cancellationReason,
      canCancel: current => sameRefundPayment(order, current) && current.totalCents === order.totalCents &&
        (current.refundedCents ?? 0) === expectedRefundedCents,
    });
    if (result.state === "missing") return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
    if (result.state === "already-cancelled") return NextResponse.json({ ok: true, refunded: result.order.paymentStatus === "refunded" });
    if (result.state === "changed") return NextResponse.json({ error: "El pago o el pedido cambió durante la cancelación. Actualiza el pedido antes de volver a intentarlo." }, { status: 409 });
    cancelledOrder = result.order;
  }

  // Lo que vuelve es lo que el cliente tiene PUESTO —lo cobrado menos lo ya
  // devuelto—. Se limita la devolución a este pedido porque un mismo cargo
  // puede estar repartido entre varias facturas. En un
  // pedido editado eso ya no es totalCents, y el correo le prometía al cliente
  // una cifra distinta de la que le llegaba a la tarjeta.
  const vueltoCents = netPaidCents(order);
  if (order.customerEmail) {
    const mail = orderCancelledEmail(order.orderNum, refunded ? vueltoCents : null, isOnline, order.locale, cancelledOrder.cancellationReason);
    await sendEmail({ orderId: order.id, to: order.customerEmail, dedupeKey: `cancel-${order.id}-${operationId ?? "unpaid"}`, ...mail });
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
      operationId,
      stripeRefundId,
      cancellationReason: cancelledOrder.cancellationReason,
    },
    flagged: true,
  });

  // El evento del calendario se borra. Un evento que sigue ahí después de
  // cancelar es una salida que alguien puede hacer.
  sincronizarEntregaEnSegundoPlano(cancelledOrder as never);

  return NextResponse.json({ ok: true, refunded });
}

