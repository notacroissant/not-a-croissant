import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";

export const runtime = "nodejs";

/** Admin toggles store config (currently: whether pre-orders are open). */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });

  let body: { preordersOpen?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const update: Record<string, unknown> = { updatedAt: Date.now() };
  if (typeof body.preordersOpen === "boolean") update.preordersOpen = body.preordersOpen;

  await adminDb().doc("config/store").set(update, { merge: true });
  return NextResponse.json({ ok: true });
}
