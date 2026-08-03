import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { sendEmail, paymentConfirmedEmail } from "@/lib/email";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Admin marks an offline (Zelle) order as paid after checking the receipt.
 * Admin-only; sets paymentStatus → "paid" and emails the customer a confirmation.
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const db = adminDb();
  const roleSnap = await db.doc(`users/${decoded.uid}`).get();
  const role = roleSnap.exists ? (roleSnap.data()?.role as string) : "customer";
  if (role !== "admin") {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }

  let orderId = "";
  let paid = true;
  try {
    const body = await req.json();
    orderId = String(body.orderId ?? "").trim();
    // Optional: allow un-verifying (back to pending) if the admin made a mistake.
    if (body.paid === false) paid = false;
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = db.doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  const wasPaid = order.paymentStatus === "paid";
  await ref.update({ paymentStatus: paid ? "paid" : "pending" });

  // Email the customer only on the pending → paid transition.
  if (paid && !wasPaid && order.customerEmail) {
    const mail = paymentConfirmedEmail(order.orderNum, order.totalCents, order.locale);
    void sendEmail({ to: order.customerEmail, ...mail });
  }

  return NextResponse.json({ ok: true, paymentStatus: paid ? "paid" : "pending" });
}
