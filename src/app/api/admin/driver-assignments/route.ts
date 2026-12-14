import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const headers = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

/** Only administrators may see the driver roster or allocate customer addresses. */
export async function GET(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return json({ error: "Sin permiso" }, 403);
  const snap = await adminDb().collection("users").where("role", "==", "driver").limit(100).get();
  return json({ drivers: snap.docs.filter(doc => doc.data().guest !== true).map(doc => ({
    uid: doc.id, name: String(doc.data().name || "").slice(0, 80),
    email: String(doc.data().email || "").slice(0, 120),
  })) });
}

export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return json({ error: "Sin permiso" }, 403);
  if (Number(req.headers.get("content-length")) > 1500) return json({ error: "Solicitud demasiado larga" }, 413);
  const body = await req.text().then(t => t.length <= 1500 ? JSON.parse(t) : null).catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) ||
    typeof body.orderId !== "string" || !ID.test(body.orderId) ||
    body.driverUid !== null && (typeof body.driverUid !== "string" || !ID.test(body.driverUid))) {
    return json({ error: "Pedido o repartidor inválido" }, 400);
  }
  const db = adminDb(), ref = db.doc(`orders/${body.orderId}`);
  const assigned: string | null = body.driverUid;
  const result = await db.runTransaction(async tx => {
    const driverRef = assigned ? db.doc(`users/${assigned}`) : null;
    const locRef = db.doc(`driverLocations/${body.orderId}`);
    const [orderSnap, driverSnap, locSnap] = await Promise.all([
      tx.get(ref), driverRef ? tx.get(driverRef) : Promise.resolve(null), tx.get(locRef),
    ]);
    const order = orderSnap.exists ? ({ ...orderSnap.data(), id: orderSnap.id } as Order) : null;
    if (!order) return { error: "Pedido no encontrado", status: 404 };
    if (order.fulfillment !== "delivery" || order.status >= 4 || order.cancelledAt || order.paymentStatus === "refunded") {
      return { error: "Este pedido no admite asignación de reparto", status: 409 };
    }
    if (assigned && (!driverSnap?.exists || driverSnap.data()?.role !== "driver" || driverSnap.data()?.guest === true)) {
      return { error: "La cuenta ya no tiene el rol Repartidor", status: 409 };
    }
    if (order.assignedDriverUid === assigned) return { ok: true, changed: false, orderNum: order.orderNum };
    tx.update(ref, { assignedDriverUid: assigned, driverAssignedBy: actor.uid, driverAssignedAt: Date.now() });
    if (locSnap.exists) tx.update(locRef, { active: false });
    return { ok: true, changed: true, orderNum: order.orderNum, before: order.assignedDriverUid ?? null };
  });
  if ("error" in result) return json({ error: result.error }, result.status);
  if (result.changed) await auditLog({ action: "driver.assign", actor: actorFrom(actor),
    summary: `Asignó el reparto de ${result.orderNum}`,
    meta: { orderId: body.orderId, fromUid: result.before, toUid: assigned }, flagged: false });
  return json({ ok: true, driverUid: assigned });
}
