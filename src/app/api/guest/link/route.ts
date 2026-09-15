import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { guestLinkForEmail } from "@/lib/guest";
export const runtime = "nodejs";
export async function GET(req: Request) {
  const user = await verifyBearer(req.headers.get("authorization"));
  if (!user || user.guest !== true) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const id = new URL(req.url).searchParams.get("orderId") || "";
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  const order = (await adminDb().doc(`orders/${id}`).get()).data();
  if (!order || order.userId !== user.uid) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  return NextResponse.json({ url: await guestLinkForEmail(id, order.customerEmail) }, { headers: { "Cache-Control": "no-store" } });
}
