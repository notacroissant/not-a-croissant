import { sendOrderNotification } from "@/lib/orderNotifications";
import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { sendEmail, dateConfirmedEmail } from "@/lib/email";
import { effectiveTimeSlot, isTimeSlot, timeSlotLabel, validServiceDate, type TimeSlot } from "@/lib/serviceSchedule";
import { scheduleOrder, ServiceScheduleError } from "@/lib/serviceScheduleServer";
import { sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";
import type { Order } from "@/lib/types";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  let body: { orderId?: unknown; date?: unknown; timeSlot?: TimeSlot | null };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "JSON inválido" }, { status: 400 }); }
  if (!body || typeof body.orderId !== "string" || !/^[a-zA-Z0-9_-]{1,160}$/.test(body.orderId) || !validServiceDate(body.date)
    || body.timeSlot != null && !isTimeSlot(body.timeSlot)) return NextResponse.json({ error: "Revisa el pedido, la fecha y la franja." }, { status: 400 });
  const orderId = body.orderId, date = body.date, timeSlot = body.timeSlot;
  try {
    const db = adminDb();
    const result = await db.runTransaction(async tx => {
      const snap = await tx.get(db.doc(`orders/${orderId}`));
      if (!snap.exists) throw new ServiceScheduleError("Pedido no encontrado", 404);
      const before = { ...snap.data(), id: snap.id } as Order;
      return { ...await scheduleOrder(tx, db, before, date, timeSlot, Date.now()), before };
    });
    if (!result.changed) return NextResponse.json({ ok: true });
    const order = result.order;
    const needsPayment = order.fulfillment === "delivery" && order.paymentStatus !== "paid";
    if (order.customerEmail) await sendEmail({ orderId: order.id, to: order.customerEmail, ...dateConfirmedEmail(order.orderNum, date, order.fulfillment, needsPayment, order.id, order.locale, effectiveTimeSlot(order), order.checkoutMode === "zelle-link", order.totalCents, order) });
    await sendOrderNotification(order.id, "date-confirmed");
    await auditLog({ action: "order.confirm-date", actor: actorFrom(decoded), summary: `Confirmó ${date} · ${timeSlotLabel(effectiveTimeSlot(order))} del pedido ${order.orderNum}`,
      meta: { orderId, date, timeSlot: effectiveTimeSlot(order), beforeDate: result.before.confirmedDate, beforeTimeSlot: effectiveTimeSlot(result.before), deliveryException: order.deliveryException === true }, flagged: order.deliveryException === true });
    sincronizarEntregaEnSegundoPlano(order);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ServiceScheduleError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[schedule] could not confirm order", error);
    return NextResponse.json({ error: "No se pudo confirmar la fecha. Revisa el pedido antes de reintentar." }, { status: 503 });
  }
}

