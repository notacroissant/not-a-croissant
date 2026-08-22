import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { sendEmail, dateConfirmedEmail } from "@/lib/email";
import type { Fulfillment, Order } from "@/lib/types";

import { sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";
export const runtime = "nodejs";

/** Admin confirms the final delivery/pickup date for an order and notifies the customer. */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let orderId = "";
  let date = "";
  try {
    const body = await req.json();
    orderId = String(body.orderId ?? "").trim();
    date = String(body.date ?? "").trim();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Fecha inválida (yyyy-mm-dd)" }, { status: 400 });
  }

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  await ref.update({ confirmedDate: date, dateConfirmedAt: Date.now() });

  const needsPayment = order.fulfillment === "delivery" && order.paymentStatus !== "paid";
  if (order.customerEmail) {
    const mail = dateConfirmedEmail(order.orderNum, date, order.fulfillment as Fulfillment, needsPayment, order.id, order.locale);
    void sendEmail({ to: order.customerEmail, ...mail });
  }

  await auditLog({
    action: "order.confirm-date",
    actor: actorFrom(decoded),
    summary: `Confirmó la fecha ${date} del pedido ${order.orderNum}`,
    meta: { orderId, orderNum: order.orderNum, date, needsPayment },
    flagged: false,
  });

  // La fecha confirmada manda, así que el evento se mueve con ella.
  sincronizarEntregaEnSegundoPlano({ ...order, confirmedDate: date } as never);

  return NextResponse.json({ ok: true });
}
