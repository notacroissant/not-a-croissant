import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { stripe } from "@/lib/stripe";
import { sendEmail, refundEmail } from "@/lib/email";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";
import { chargedCentsOf } from "@/lib/orderEdit";
import { cobradoPorStripe } from "@/lib/orderPayment";
import { paymentIntentDeFactura } from "@/lib/stripeInvoice";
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

  /**
   * Por dónde salió el dinero, y por dónde tiene que volver.
   *
   * Un pedido mayorista cobrado por FACTURA no tiene `stripePaymentIntentId`:
   * el cargo cuelga del pago de la factura. Antes eso caía en el mismo saco que
   * un Zelle —"offline, se devuelve a mano"— así que la ruta marcaba el pedido
   * «reembolsado» sin llamar a Stripe y le mandaba al cliente un correo
   * diciéndole que el dinero volvía a su tarjeta. El dinero seguía en Stripe.
   */
  const porStripe = cobradoPorStripe(order);
  let piId = order.stripePaymentIntentId ?? null;
  if (porStripe && !piId) piId = await paymentIntentDeFactura(order.stripeInvoiceId);

  if (porStripe && !piId) {
    // Se cobró por Stripe pero no se puede llegar al cargo. Negarse es lo
    // correcto: marcar «reembolsado» aquí sería anotar —y prometerle al
    // cliente— una devolución que no ha ocurrido.
    return NextResponse.json(
      {
        error: `El pedido ${order.orderNum} se cobró por Stripe y no se pudo llegar al cargo para devolverlo. Hazlo desde el panel de Stripe y luego márcalo aquí.`,
      },
      { status: 409 }
    );
  }

  /**
   * El importe se RESERVA antes de mover el dinero, dentro de una transacción.
   *
   * El tope se calculaba antes de la transacción, así que dos reembolsos a la
   * vez veían los dos el total entero disponible: en un pedido de Zelle —donde
   * Stripe no está para frenarlo— quedaban anotados (y prometidos al cliente)
   * el doble de lo cobrado. Es el mismo patrón que ya usa la reserva del cupón.
   */
  const reserva = await adminDb().runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (!cur.exists) return null;
    const prev = Math.max(0, Math.floor(Number(cur.data()?.refundedCents) || 0));
    const restante = Math.max(0, charged - prev);
    if (restante <= 0) return null;
    const pedido = Math.floor(Number(rawAmount));
    const importe = Number.isFinite(pedido) && pedido > 0 ? Math.min(pedido, restante) : restante;
    const total = prev + importe;
    tx.update(ref, {
      refundedCents: total,
      ...(total >= charged ? { paymentStatus: "refunded" } : {}),
    });
    return { importe, total, restante };
  });

  if (!reserva) return NextResponse.json({ ok: true, alreadyRefunded: true });

  const amountCents = reserva.importe;
  const isPartial = amountCents < reserva.restante;
  const isOnline = porStripe;

  if (isOnline && piId) {
    try {
      await stripe.refunds.create({ payment_intent: piId, amount: amountCents });
    } catch (e) {
      // Stripe dijo que no: se deshace la reserva. Dejarla puesta anotaría un
      // reembolso que nunca salió y bloquearía el que sí se pueda hacer.
      console.error("[refund] Stripe refund failed", e);
      await adminDb().runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        const prev = Math.max(0, Math.floor(Number(cur.data()?.refundedCents) || 0));
        tx.update(ref, {
          refundedCents: Math.max(0, prev - amountCents),
          ...(cur.data()?.paymentStatus === "refunded" ? { paymentStatus: "paid" } : {}),
        });
      });
      return NextResponse.json({ error: "No se pudo reembolsar en Stripe" }, { status: 502 });
    }
  }

  const refundedCents = reserva.total;
  const fullyRefunded = refundedCents >= charged;

  if (order.customerEmail) {
    const mail = refundEmail(order.orderNum, amountCents, isPartial, isOnline, order.locale);
    await sendEmail({ orderId: order.id, to: order.customerEmail, ...mail });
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
    },
    flagged: true,
  });

  return NextResponse.json({ ok: true, refundedCents, fullyRefunded });
}

