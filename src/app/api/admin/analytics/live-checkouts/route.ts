import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { readCheckoutPresence } from "@/lib/funnelServer";

export const runtime = "nodejs";

export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "No autorizado" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  try {
    return NextResponse.json(await readCheckoutPresence(), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "No se pudo actualizar la actividad." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
