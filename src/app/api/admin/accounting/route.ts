import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { AccountingError, accountingData, mutateLedger, syncLedger } from "@/lib/accountingServer";
export const runtime = "nodejs";
export const maxDuration = 300;
export async function GET(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  try { return NextResponse.json(await accountingData(), { headers: { "Cache-Control": "private, no-store" } }); }
  catch (e) { console.error("[accounting] read", e); return NextResponse.json({ error: "No se pudo leer la contabilidad. Inténtalo de nuevo." }, { status: 503 }); }
}
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  let body: Record<string, unknown>;
  try { body = await req.json(); if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error(); }
  catch { return NextResponse.json({ error: "JSON inválido" }, { status: 400 }); }
  try { return NextResponse.json(body.action === "sync" ? await syncLedger(actor) : await mutateLedger(body, actor)); }
  catch (e) { if (e instanceof AccountingError) return NextResponse.json({ error: e.message }, { status: e.status }); console.error("[accounting] change", e); return NextResponse.json({ error: "No se pudo guardar. Puedes reintentar sin duplicar el movimiento." }, { status: 503 }); }
}
