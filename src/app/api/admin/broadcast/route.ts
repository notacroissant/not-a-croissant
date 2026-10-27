import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
export const runtime = "nodejs";
/** Retire the unversioned fan-out endpoint, including callers with an old cached UI. */
export async function POST(req: Request) {
  if (!(await verifyAdmin(req.headers.get("authorization")))) return NextResponse.json({ error: "Sin permiso." }, { status: 403 });
  return NextResponse.json({ error: "Los anuncios se gestionan ahora desde Email → Campañas. Guarda un borrador y revisa los destinatarios antes de enviar." }, { status: 410, headers: { "Cache-Control": "no-store" } });
}
