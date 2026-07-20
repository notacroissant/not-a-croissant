import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";

export const runtime = "nodejs";

/** Admin saves/clears an internal note on an order (not shown to the customer). */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let orderId = "";
  let note = "";
  try {
    const body = await req.json();
    orderId = String(body.orderId ?? "").trim();
    note = String(body.note ?? "");
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  await adminDb().doc(`orders/${orderId}`).update({ adminNote: note.trim() || null });
  return NextResponse.json({ ok: true });
}
