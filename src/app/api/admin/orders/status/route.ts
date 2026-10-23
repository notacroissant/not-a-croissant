import { queueOrderWhatsapp, dispatchOrderWhatsapp } from "@/lib/orderWhatsapp";
import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { customerSteps, STATUS_LABELS } from "@/lib/catalog";
import { sendEmail, statusChangeEmail } from "@/lib/email";
import type { Fulfillment, Order, OrderStatus } from "@/lib/types";
import { prepareManualLinkClosure } from "@/lib/manualLinkLifecycle";

export const runtime = "nodejs";

/**
 * Fijar el estado de un pedido, en cualquier dirección.
 *
 * El botón grande del panel sólo AVANZA, que es lo correcto para el día a día:
 * un toque, un paso. Pero avanzar de más no se podía deshacer, y un pedido que
 * dice "entregado" cuando sigue en el horno es peor que uno atrasado.
 *
 * Tres cuidados, que son la razón de que esto no sea un simple `update`:
 *
 *  1. **Retroceder NO avisa al cliente.** Ya recibió "tu pedido está listo"; un
 *     segundo correo diciendo lo mismo, o peor, uno de "en camino" después de
 *     haberlo recibido, es la clase de mensaje que hace desconfiar de la tienda.
 *  2. **Retroceder desde "en camino" apaga el mapa en vivo.** Si no, el cliente
 *     sigue viendo a un repartidor que ya no va para allá.
 *  3. **Un pedido de retiro no pasa por "en camino".** Ese paso no existe en su
 *     recorrido y dejaría la barra de progreso en un estado imposible.
 */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: { orderId?: string; status?: number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const orderId = String(body.orderId ?? "").trim();
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const status = Math.round(Number(body.status));
  if (!Number.isInteger(status) || status < 0 || status > 4) {
    return NextResponse.json({ error: "Ese estado no existe." }, { status: 400 });
  }

  const db = adminDb();
  const ref = db.doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  if (order.cancelledAt) {
    return NextResponse.json({ error: "Este pedido está cancelado." }, { status: 409 });
  }

  const fulfillment = order.fulfillment as Fulfillment;
  const permitidos = customerSteps(fulfillment).map((s) => s.status);
  if (!permitidos.includes(status as OrderStatus)) {
    return NextResponse.json(
      { error: `Un pedido de ${fulfillment === "delivery" ? "delivery" : "retiro"} no pasa por «${STATUS_LABELS[status]}».` },
      { status: 400 }
    );
  }

  if (status === order.status) return NextResponse.json({ ok: true, unchanged: true });

  const atras = status < order.status;
  const changed = await db.runTransaction(async tx => {
    const current = await tx.get(ref);
    if (!current.exists || !current.updateTime?.isEqual(snap.updateTime!)) return false;
    const before = { ...current.data(), id: ref.id } as Order;
    const closeLinks = status === 4 ? await prepareManualLinkClosure(tx, before, Date.now()) : () => {};
    closeLinks();
    tx.update(ref, { status: status, statusEditedAt: Date.now() });
    queueOrderWhatsapp(tx, before, { ...before, status: status as OrderStatus });
    return true;
  });
  if (!changed) return NextResponse.json({ error: "El pedido cambió. Actualiza antes de continuar." }, { status: 409 });
  await dispatchOrderWhatsapp(orderId);

  // Volver atrás desde "en camino": el repartidor ya no va, y el mapa del
  // cliente tiene que dejar de moverse.
  if (atras && order.status === 3) {
    await db.doc(`driverLocations/${orderId}`).set({ active: false }, { merge: true }).catch(() => {});
  }

  // Sólo se avisa al avanzar. Ver el comentario de arriba.
  if (!atras && order.customerEmail && (status === 2 || status === 3 || status === 4)) {
    const mail = statusChangeEmail(order.orderNum, status as 2 | 3 | 4, fulfillment, order.locale);
    await sendEmail({ orderId: order.id, to: order.customerEmail, ...mail });
  }

  await auditLog({
    action: "order.set-status",
    actor: actorFrom(decoded),
    summary: `${atras ? "Retrocedió" : "Puso"} el pedido ${order.orderNum} de ${STATUS_LABELS[order.status]} a ${STATUS_LABELS[status]}${
      atras ? " (sin avisar al cliente)" : ""
    }`,
    meta: { orderId, orderNum: order.orderNum, fromStatus: order.status, toStatus: status, atras },
    // Retroceder es corregir un error, y conviene poder verlos todos juntos.
    flagged: atras,
  });

  return NextResponse.json({ ok: true, status, atras });
}


