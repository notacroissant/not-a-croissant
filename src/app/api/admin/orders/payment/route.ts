import { queueOrderWhatsapp, dispatchOrderWhatsapp } from "@/lib/orderWhatsapp";
import { notifyAdminPayment } from "@/lib/paymentPush";
import { sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";
import { queueOrderEmail, dispatchOrderEmail } from "@/lib/orderEmailEvents";
import { validPaymentDate } from "@/lib/paymentDate";
import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";
import { aplicarCambio, bloqueoDeCambio, propinaBlocker, type CambioDePago } from "@/lib/orderPayment";
import { prepareFirstPayment } from "@/lib/referralServer";
import type { Order, PaymentMethod, PaymentStatus } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Corregir a mano si un pedido está pagado y por qué medio.
 *
 * La realidad del mostrador no cabe en el formulario: el cliente dijo Zelle y
 * al final pagó en efectivo, o pagó al recoger, o entró marcado como pagado por
 * error. Sin esto, ese pedido mentía en las Ventas para siempre.
 *
 * `verifyAdmin` y no `verifyStaff`: aquí se declara dinero cobrado.
 *
 * Las reglas —qué se deja y qué no— viven en src/lib/orderPayment.ts, en
 * funciones puras que se leen de un tirón y se prueban sin base de datos. Esta
 * ruta sólo lee, comprueba, escribe y lo cuenta.
 */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: { orderId?: string; paymentStatus?: string; paymentMethod?: string; tipCents?: unknown; paidAt?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const orderId = String(body.orderId ?? "").trim();
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = adminDb().doc(`orders/${orderId}`);
  const result = await adminDb().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { error: "Pedido no encontrado", status: 404 } as const;
    const order = { id: snap.id, ...snap.data() } as Order;
    const cambio: CambioDePago = {};
    if (body.paymentStatus) cambio.paymentStatus = body.paymentStatus as PaymentStatus;
    if (body.paymentMethod) cambio.paymentMethod = body.paymentMethod as PaymentMethod;
    if (body.tipCents !== undefined) {
      const error = propinaBlocker(order, body.tipCents);
      if (error) return { error, status: 400 } as const;
      cambio.tipCents = Math.max(0, Math.floor(Number(body.tipCents)));
    }
    const error = bloqueoDeCambio(order, cambio);
    if (error) return { error, status: 409 } as const;
    const change = aplicarCambio(order, cambio);
    if (body.paidAt !== undefined) {
      if (!validPaymentDate(body.paidAt) || (cambio.paymentStatus ?? order.paymentStatus) !== "paid") return { error: "Revisa la fecha de cobro; debe corresponder a un pago confirmado y no puede estar en el futuro.", status: 400 } as const;
      if (order.paidAtSource === "stripe") return { error: "La fecha confirmada por Stripe no se modifica manualmente.", status: 409 } as const;
      if (body.paidAt !== order.paidAt) {
        Object.assign(change.patch, { paidAt: body.paidAt, paidAtSource: "manual", paymentEditedAt: Date.now() });
        change.resumen = "Actualizó la fecha de cobro";
        change.flagged = true;
      }
    }
    if (order.paymentStatus === "paid" || change.patch.paymentStatus === "paid") {
      const evidence = order.paymentStatus === "paid"
        ? { amountCents: order.chargedCents ?? order.totalCents, paidAt: order.paidAt, source: "legacy" as const }
        : { amountCents: order.totalCents, paidAt: change.patch.paidAt as number | null, source: "manual" as const };
      const applyFirstPayment = await prepareFirstPayment(tx, order, evidence);
      applyFirstPayment();
    }
    if (Object.keys(change.patch).length) { tx.update(ref, change.patch); queueOrderWhatsapp(tx, order, { ...order, ...change.patch } as Order); }
    if (change.patch.paymentStatus === "paid") queueOrderEmail(tx, order, "payment-confirmed");
    return { order, ...change };
  });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  const { order, patch, resumen, flagged } = result;
  if (patch.paymentStatus && patch.paymentStatus !== "paid" && order.fulfillment === "delivery") sincronizarEntregaEnSegundoPlano(order);
  await dispatchOrderWhatsapp(order.id);
  if ((patch.paymentStatus ?? order.paymentStatus) === "paid") await dispatchOrderEmail(order.id, "payment-confirmed");
  if (!Object.keys(patch).length) return NextResponse.json({ ok: true, unchanged: true });

  await auditLog({
    action: "order.payment",
    actor: actorFrom(decoded),
    summary: `${resumen} del pedido ${order.orderNum} (${fmtCents(order.totalCents)})`,
    meta: {
      orderId,
      orderNum: order.orderNum,
      totalCents: order.totalCents,
      antes: { paymentStatus: order.paymentStatus, paymentMethod: order.paymentMethod },
      despues: patch,
    },
    flagged,
  });

  // Si el pedido tenía una factura de Stripe sin pagar y ahora se cobró por
  // fuera, esa factura sigue abierta en Stripe pidiendo el dinero otra vez. La
  // aplicación no la anula sola —eso es una decisión suya— pero lo avisa.
  if (patch.paymentStatus === "paid") await notifyAdminPayment(order.id);
  const facturaAbierta = patch.paymentStatus === "paid" && order.stripeInvoiceStatus === "open";

  return NextResponse.json({ ok: true, facturaAbierta, url: order.stripeInvoiceUrl ?? null });
}



