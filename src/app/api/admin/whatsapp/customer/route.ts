import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { whatsappCustomerContext } from "@/lib/whatsappCustomerServer";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { auditLog, actorFrom } from "@/lib/audit";

export const runtime = "nodejs";
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const threadId = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const hints = (value: unknown): string[] => typeof value === "string" ? value.split(",").slice(0, 30) : [];

export async function GET(req: Request) {
  const admin = await verifyAdmin(req.headers.get("authorization"));
  if (!admin) return json({ error: "Sin permiso" }, 403);
  const params = new URL(req.url).searchParams, id = params.get("thread");
  if (!threadId(id)) return json({ error: "Conversación inválida." }, 400);
  const limit = await rateLimit(`whatsapp-customer-${admin.uid}`, 60, 60000);
  if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
  try {
    const thread = (await adminDb().doc(`whatsappThreads/${id}`).get()).data();
    if (!thread) return json({ error: "Conversación no encontrada." }, 404);
    return json(await whatsappCustomerContext(thread, hints(params.get("known"))));
  } catch { return json({ error: "No se pudo cargar la ficha. Puedes seguir respondiendo y volver a intentarlo." }, 503); }
}

export async function POST(req: Request) {
  const admin = await verifyAdmin(req.headers.get("authorization"));
  if (!admin) return json({ error: "Sin permiso" }, 403);
  const body = await req.json().catch(() => null), id = body?.threadId, key = body?.key;
  if (!threadId(id) || typeof key !== "string" || !key || key.length > 300) return json({ error: "Selección inválida." }, 400);
  const limit = await rateLimit(`whatsapp-customer-${admin.uid}`, 60, 60000);
  if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
  try {
    const ref = adminDb().doc(`whatsappThreads/${id}`), thread = (await ref.get()).data();
    if (!thread) return json({ error: "Conversación no encontrada." }, 404);
    const context = await whatsappCustomerContext(thread, hints(body.known));
    if (context.selection === "linked_order") return json({ error: "La ficha corresponde al pedido vinculado. Cambia o desvincula ese pedido para elegir otro cliente." }, 409);
    if (!context.candidates.some(c => c.key === key)) return json({ error: "Ese perfil ya no coincide con el teléfono. Actualiza la ficha." }, 409);
    const saved = await adminDb().runTransaction(async tx => {
      const latest = (await tx.get(ref)).data();
      if (!latest || latest.phone !== thread.phone || (latest.orderId || null) !== (thread.orderId || null) || (latest.customerKey || null) !== (thread.customerKey || null)) return false;
      tx.update(ref, { customerKey: key, customerSelectedBy: admin.uid, customerSelectedAt: Date.now() });
      return true;
    });
    if (!saved) return json({ error: "La ficha cambió. Actualiza antes de elegir el perfil." }, 409);
    await auditLog({ action: "whatsapp.manage", actor: actorFrom(admin), summary: "Seleccionó la ficha del cliente en WhatsApp", meta: { threadId: id, customerKey: key } });
    return json({ ok: true });
  } catch { return json({ error: "No se pudo guardar la selección. Actualiza la ficha antes de reintentar." }, 503); }
}
