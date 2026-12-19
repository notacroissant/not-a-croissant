import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { hasInvoice, orderDue, validDueDate } from "@/lib/paymentTerms";
import type { Order } from "@/lib/types";

export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body.orderId !== "string" || !/^[\w-]{1,120}$/.test(body.orderId)
      || (body.date !== null && !validDueDate(body.date))) {
    return NextResponse.json({ error: "Revisa el pedido y el vencimiento." }, { status: 400 });
  }
  const db = adminDb();
  const ref = db.doc("orders/" + body.orderId);
  const changed = await db.runTransaction(async tx => {
    const order = (await tx.get(ref)).data() as Order | undefined;
    if (!order || !order.wholesale || hasInvoice(order) || !orderDue(order) || order.paymentStatus === "paid"
        || (order.paymentDueDate ?? null) !== body.previous || (order.confirmedDate ?? null) !== body.delivery) return false;
    tx.update(ref, { paymentDueDate: body.date, paymentTerms: null });
    return true;
  });
  if (!changed) return NextResponse.json({ error: "El pedido cambió o ya está facturado. Vuelve a abrirlo." }, { status: 409 });
  await auditLog({ action: "order.edit", actor: actorFrom(actor), summary: "Cambió solo el vencimiento del pedido",
    meta: { orderId: body.orderId, before: body.previous, after: body.date } });
  return NextResponse.json({ ok: true });
}
