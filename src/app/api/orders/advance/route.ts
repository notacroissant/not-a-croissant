import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { nextStatus } from "@/lib/catalog";
import type { Fulfillment, Order, OrderStatus } from "@/lib/types";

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

  let orderId = "";
  try {
    ({ orderId } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = db.doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  // Drivers only touch delivery orders.
  if (role === "driver" && order.fulfillment !== "delivery") {
    return NextResponse.json({ error: "Sin permiso para este pedido" }, { status: 403 });
  }

  const next = nextStatus(order.status, order.fulfillment as Fulfillment);
  if (next === null) {
    return NextResponse.json({ error: "El pedido ya está entregado" }, { status: 409 });
  }

  await ref.update({ status: next });
  void notifyCustomer(order, next);

  return NextResponse.json({ status: next });
}

// ── Customer notification on status change (Resend email; no-op if unconfigured). ──
async function notifyCustomer(order: Order, status: OrderStatus) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!key || !from || !order.customerEmail) return;

  const messages: Partial<Record<OrderStatus, { subject: string; body: string }>> = {
    2: {
      subject: `Tu pedido ${order.orderNum} está listo 🥐`,
      body:
        order.fulfillment === "delivery"
          ? "¡Tus medialunas están listas! Salen a reparto en breve."
          : "¡Tus medialunas están listas para pickup! Te esperamos.",
    },
    3: {
      subject: `Tu pedido ${order.orderNum} va en camino 🚗`,
      body: "Tu pedido salió a reparto — llega pronto a tu puerta.",
    },
    4: {
      subject: `Tu pedido ${order.orderNum} fue entregado ✓`,
      body: "¡Entregado! Gracias por elegir Not a Croissant. A disfrutar 🥐",
    },
  };
  const msg = messages[status];
  if (!msg) return;

  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: order.customerEmail,
        subject: msg.subject,
        html: `<p>${msg.body}</p><p>Pedido <b>${order.orderNum}</b>.</p>`,
      }),
    });
  } catch (e) {
    console.error("[advance] notification failed", e);
  }
}
