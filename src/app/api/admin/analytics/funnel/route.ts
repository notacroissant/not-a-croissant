import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { readFunnelReport } from "@/lib/funnelServer";
export const runtime = "nodejs";
export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get("authorization"))) return NextResponse.json({ error: "No autorizado" }, { status: 403 });
  const days = Number(new URL(req.url).searchParams.get("days") || 30);
  if (days !== 1 && days !== 7 && days !== 30 && days !== 90) return NextResponse.json({ error: "Período inválido" }, { status: 400 });
  try {
    return NextResponse.json(await readFunnelReport(days), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "No se pudo cargar el recorrido de compra. Vuelve a intentarlo." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
