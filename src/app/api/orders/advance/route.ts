import { prepareDeliveryPhoto, recordDeliveryPhoto, PhotoError } from "@/lib/deliveryPhotoServer";
import { queueOrderWhatsapp } from "@/lib/orderWhatsapp";
import { sendOrderNotification } from "@/lib/orderNotifications";
import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { nextStatus, STATUS_LABELS } from "@/lib/catalog";
import { sendEmail, statusChangeEmail } from "@/lib/email";
import type { Fulfillment, Order, OrderStatus } from "@/lib/types";
import { mayDriverAdvanceOrder } from "@/lib/driverAssignment";
import { prepareManualLinkClosure } from "@/lib/manualLinkLifecycle";

export const runtime = "nodejs";

/**
 * Advance an order to its next status (obrador + driver). Server-side so clients
 * can't forge status jumps, and so each transition can fire a customer notification.
 * Drivers may only advance delivery orders; admins may advance anything.
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const db = adminDb();
  const roleSnap = await db.doc(`users/${decoded.uid}`).get();
  const role = roleSnap.exists ? (roleSnap.data()?.role as string) : "customer";
  if (role !== "admin" && role !== "driver") {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }

  let orderId: string, deliveryPhoto: unknown, expectedStatus: unknown;
  try {
    ({ orderId, deliveryPhoto, expectedStatus } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (typeof orderId !== "string" || !/^[\w-]{1,128}$/.test(orderId)) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = db.doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  // A cancelled order is done. Without this the obrador could cancel one and
  // then advance it by mistake, emailing the customer "your order is ready".
  if (order.cancelledAt) {
    return NextResponse.json({ error: "Este pedido está cancelado." }, { status: 409 });
  }

  // Drivers only touch delivery orders.
  if (role === "driver" && !mayDriverAdvanceOrder(order, decoded.uid)) {
    return NextResponse.json({ error: "Esta entrega no está asignada a tu cuenta o no está lista para reparto." }, { status: 403 });
  }

  const next = nextStatus(order.status, order.fulfillment as Fulfillment);
  if (next === null) {
    return NextResponse.json({ error: "El pedido ya está entregado" }, { status: 409 });
  }

  if (expectedStatus != null && expectedStatus !== order.status) return NextResponse.json({ error: "Actualiza la lista de entregas." }, { status: 409 });
  if (deliveryPhoto != null && (order.status !== 3 || next !== 4 || order.fulfillment !== "delivery" || order.paymentStatus === "refunded")) {
    return NextResponse.json({ error: "Solo puedes adjuntar una foto al entregar." }, { status: 400 });
  }
  let photo;
  try { photo = await prepareDeliveryPhoto(deliveryPhoto); }
  catch (e) {
    if (e instanceof PhotoError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  const changed = await db.runTransaction(async tx => {
    const current = await tx.get(ref);
    if (!current.exists || !current.updateTime?.isEqual(snap.updateTime!)) return false;
    const before = { ...current.data(), id: ref.id } as Order;
    if (role === "driver" && !mayDriverAdvanceOrder(before, decoded.uid)) return false;
    const closeLinks = next === 4 ? await prepareManualLinkClosure(tx, before, Date.now()) : () => {};
    closeLinks();
    const now = Date.now();
    tx.update(ref, { status: next, statusEditedAt: now, ...recordDeliveryPhoto(tx, before, next, now, photo) });
    queueOrderWhatsapp(tx, before, { ...before, status: next as OrderStatus });
    return true;
  });
  if (!changed) return NextResponse.json({ error: "El pedido cambió. Actualiza antes de continuar." }, { status: 409 });
  await notifyCustomer(order, next, !!photo);

  await auditLog({
    action: "order.advance",
    actor: actorFrom(decoded),
    summary: `Avanzó el pedido ${order.orderNum} a ${STATUS_LABELS[next]}`,
    meta: { orderId, orderNum: order.orderNum, fromStatus: order.status, toStatus: next },
    flagged: false,
  });

  return NextResponse.json({ status: next });
}

// ── Customer notification on status change (Resend email; no-op if unconfigured). ──
async function notifyCustomer(order: Order, status: OrderStatus, withPhoto: boolean) {
  if (status !== 2 && status !== 3 && status !== 4) return;
  const mail = statusChangeEmail(order.orderNum, status, order.fulfillment as Fulfillment, order.locale, withPhoto, order.userId === "manual");
  await Promise.all([
    sendOrderNotification(order.id, `status-${status}`),
    order.customerEmail ? sendEmail({ orderId: order.id, to: order.customerEmail, ...mail }) : Promise.resolve(false),
  ]);
}


