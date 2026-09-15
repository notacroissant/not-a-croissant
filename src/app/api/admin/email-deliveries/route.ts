import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { dispatchEmail, emailRows, refreshEmailStatus } from "@/lib/emailDelivery";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { auditLog, actorFrom } from "@/lib/audit";
export const runtime = "nodejs";

export async function GET(req: Request) {
  if (!await verifyAdmin(req.headers.get("authorization"))) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const orderId = new URL(req.url).searchParams.get("orderId") || undefined;
  if (orderId && !/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  return NextResponse.json({ rows: await emailRows(orderId) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const rl = await rateLimit(`email-review:${actor.uid}`, 30, 60_000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);
  const body = await req.json().catch(() => null);
  if (!body || typeof body.id !== "string" || !/^[a-f0-9-]{20,70}$/.test(body.id) || !["retry", "check"].includes(body.action)) return NextResponse.json({ error: "Solicitud inválida" }, { status: 400 });
  try {
    if (body.action === "check") await refreshEmailStatus(body.id);
    else {
      const sent = await dispatchEmail(body.id);
      await auditLog({ action: "email.retry", actor: actorFrom(actor), summary: sent ? "Reintentó un correo: envío aceptado" : "Reintentó un correo: revisar estado", meta: { emailId: body.id, sent } });
      if (!sent) return NextResponse.json({ error: "No se pudo confirmar el envío. Revisa su estado antes de volver a intentarlo." }, { status: 409 });
    }
    return NextResponse.json({ ok: true });
  } catch { return NextResponse.json({ error: "No se pudo actualizar el correo." }, { status: 503 }); }
}
