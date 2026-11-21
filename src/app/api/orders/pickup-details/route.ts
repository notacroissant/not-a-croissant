import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { privatePickupDetails } from "@/lib/pickupDetailsServer";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "Vary": "Authorization" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

export async function GET(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return json({ error: "No autenticado" }, 401);
  const id = new URL(req.url).searchParams.get("orderId");
  if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return json({ error: "Pedido inválido" }, 400);
  try {
    const snapshot = await adminDb().doc(`orders/${id}`).get();
    const order = snapshot.data() as Order | undefined;
    // Use the same response for a missing order and another customer's order.
    if (!order || order.userId !== decoded.uid) return json({ error: "Pedido no encontrado" }, 404);
    return json({ pickupDetails: privatePickupDetails(order) });
  } catch {
    return json({ error: "No se pudo consultar la recogida." }, 503);
  }
}
