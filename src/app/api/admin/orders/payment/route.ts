import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";
import { aplicarCambio, bloqueoDeCambio, propinaBlocker, type CambioDePago } from "@/lib/orderPayment";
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

  let body: { orderId?: string; paymentStatus?: string; paymentMethod?: string; tipCents?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const orderId = String(body.orderId ?? "").trim();
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  const cambio: CambioDePago = {};
  if (body.paymentStatus) cambio.paymentStatus = body.paymentStatus as PaymentStatus;
  if (body.paymentMethod) cambio.paymentMethod = body.paymentMethod as PaymentMethod;
  // La propina: lo que pagó de más. Se valida aparte porque es un importe y no
  // una opción de una lista — y porque suma a los ingresos, así que un cero de
  // más aquí ensucia las cuentas de un mes entero.
  if (body.tipCents !== undefined) {
    const malo = propinaBlocker(order, body.tipCents);
    if (malo) return NextResponse.json({ error: malo }, { status: 400 });
    cambio.tipCents = Math.max(0, Math.floor(Number(body.tipCents)));
  }

  const bloqueo = bloqueoDeCambio(order, cambio);
  if (bloqueo) return NextResponse.json({ error: bloqueo }, { status: 409 });

  const { patch, resumen, flagged } = aplicarCambio(order, cambio);
  if (Object.keys(patch).length === 0) return NextResponse.json({ ok: true, unchanged: true });

  await ref.update(patch);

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
  const facturaAbierta = patch.paymentStatus === "paid" && order.stripeInvoiceStatus === "open";

  return NextResponse.json({ ok: true, facturaAbierta, url: order.stripeInvoiceUrl ?? null });
}
