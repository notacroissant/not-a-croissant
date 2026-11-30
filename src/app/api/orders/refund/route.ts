import { NextResponse } from "next/server";
import { sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { sendEmail, refundEmail } from "@/lib/email";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";
import { chargedCentsOf } from "@/lib/orderEdit";
import { settleOrderRefund } from "@/lib/orderRefundOperation";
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

  let orderId: string;
  let rawAmount: unknown;
  let expectedRefundedCents: unknown;
  try {
    ({ orderId, amountCents: rawAmount, expectedRefundedCents } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  orderId = String(orderId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) return NextResponse.json({ error: "orderId inválido" }, { status: 400 });
  if (rawAmount !== undefined && (typeof rawAmount !== "number" || !Number.isSafeInteger(rawAmount) || rawAmount <= 0)) {
    return NextResponse.json({ error: "El importe debe ser un número entero de centavos mayor que cero." }, { status: 400 });
  }

  if (typeof expectedRefundedCents !== "number" || !Number.isSafeInteger(expectedRefundedCents) || expectedRefundedCents < 0) {
    return NextResponse.json({ error: "Actualiza la pantalla del pedido antes de reembolsar; falta comprobar el saldo que estás viendo." }, { status: 400 });
  }

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  if (order.paymentStatus === "refunded") {
    return NextResponse.json({ ok: true, alreadyRefunded: true });
  }

  // No se devuelve lo que nunca se cobró: en un pedido por Zelle sin verificar
  // esto sólo lo marcaba como reembolsado y le mandaba al cliente un correo
  // diciéndole que le devolvimos dinero que nunca pagó.
  if (order.paymentStatus !== "paid") {
    return NextResponse.json(
      { error: `El pedido ${order.orderNum} no está pagado — no hay nada que reembolsar.` },
      { status: 409 }
    );
  }

  const charged = chargedCentsOf(order);
  if ((order.refundedCents ?? 0) >= charged) return NextResponse.json({ ok: true, alreadyRefunded: true });
  const result = await settleOrderRefund(order, {
    kind: "refund", expectedRefundedCents,
    ...(typeof rawAmount === "number" ? { amountCents: rawAmount } : {}),
  });
  if (!result.ok) return NextResponse.json({ error: result.error, pending: !!result.pending }, { status: result.status });
  const amountCents = result.operation.amountCents;
  const refundedCents = result.order.refundedCents ?? 0;
  const fullyRefunded = result.order.paymentStatus === "refunded";
  if (fullyRefunded && result.order.fulfillment === "delivery") sincronizarEntregaEnSegundoPlano(result.order);
  if (!result.applied) return NextResponse.json({ ok: true, alreadyApplied: true, refundedCents, fullyRefunded });
  const isPartial = amountCents < result.operation.chargedCents - result.operation.refundedBeforeCents;
  const isOnline = result.operation.source === "stripe";

  if (order.customerEmail) {
    const mail = refundEmail(order.orderNum, amountCents, isPartial, isOnline, order.locale);
    await sendEmail({ orderId: order.id, to: order.customerEmail, dedupeKey: `refund-${order.id}-${result.operation.id}`, ...mail });
  }

  // Always flagged: a refund moves real money out.
  await auditLog({
    action: "order.refund",
    actor: actorFrom(decoded),
    summary: `Reembolsó ${fmtCents(amountCents)} (${isPartial ? "parcial" : "total"}) del pedido ${order.orderNum}`,
    meta: {
      orderId,
      orderNum: order.orderNum,
      amountCents,
      isPartial,
      fullyRefunded,
      operationId: result.operation.id,
      stripeRefundId: result.operation.stripeRefundId ?? null,
    },
    flagged: true,
  });

  return NextResponse.json({ ok: true, refundedCents, fullyRefunded });
}

