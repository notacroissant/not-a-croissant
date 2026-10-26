import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { readShoppingActivity } from "@/lib/funnelServer";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get("authorization"))) return NextResponse.json({ error: "No autorizado" }, { status: 403, headers });
  try { return NextResponse.json(await readShoppingActivity(), { headers }); }
  catch { return NextResponse.json({ error: "No pudimos actualizar la actividad de la tienda." }, { status: 503, headers }); }
}
