import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { stripe } from "@/lib/stripe";
import { sendEmail, refundEmail } from "@/lib/email";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";
import { chargedCentsOf } from "@/lib/orderEdit";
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

  // Cuánto se devolvió ya y cuánto queda. El techo es lo que de verdad se le
  // COBRÓ al cliente, no la factura: editar un pedido reescribe totalCents, y
  // usar la factura después de una edición a la baja recortaba el reembolso
  // posible justo en la diferencia que la edición ya había devuelto.
  const alreadyRefunded = Math.max(0, Math.floor(Number(order.refundedCents) || 0));
  const charged = chargedCentsOf(order);
  const remaining = Math.max(0, charged - alreadyRefunded);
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

  // El acumulado se suma leyendo el valor de AHORA, dentro de una transacción.
  // Leerlo antes y escribirlo después hacía que dos reembolsos parciales a la
  // vez pisaran el total: Stripe cobraba los dos, pero en los libros quedaba
  // anotado uno solo.
  const refundedCents = await adminDb().runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    const prev = Math.max(0, Math.floor(Number(cur.data()?.refundedCents) || 0));
    const total = prev + amountCents;
    tx.update(ref, {
      refundedCents: total,
      // Only flip the payment status once the whole order is covered.
      ...(total >= charged ? { paymentStatus: "refunded" } : {}),
    });
    return total;
  });
  const fullyRefunded = refundedCents >= charged;

  if (order.customerEmail) {
    const mail = refundEmail(order.orderNum, amountCents, isPartial, isOnline, order.locale);
    void sendEmail({ to: order.customerEmail, ...mail });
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
