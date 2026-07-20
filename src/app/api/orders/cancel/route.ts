import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { sendEmail } from "@/lib/email";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";

/** Admin cancels an order. Marks cancelledAt and notifies the customer (best-effort). */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let orderId = "";
  try {
    ({ orderId } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  orderId = String(orderId ?? "").trim();
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  await ref.update({ cancelledAt: Date.now() });

  if (order.customerEmail) {
    void sendEmail({
      to: order.customerEmail,
      subject: `Tu pedido ${order.orderNum} fue cancelado`,
      preview: `Cancelamos el pedido ${order.orderNum}.`,
      body: `<p style="margin:0 0 12px">Hola,</p>
        <p style="margin:0 0 12px">Cancelamos tu pedido <b>${order.orderNum}</b>. Si ya habías pagado, te contactaremos para el reembolso. Ante cualquier duda, respondé este correo.</p>
        <p style="margin:0">Gracias por tu comprensión. 🥐</p>`,
    });
  }

  return NextResponse.json({ ok: true });
}
