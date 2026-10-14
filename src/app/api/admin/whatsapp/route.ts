import { FieldPath } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { actOnWhatsapp, InboxError, whatsappConfig, whatsappThreadKey } from "@/lib/whatsappInbox";
import { normalizeWhatsappPhone } from "@/lib/whatsappWorkspace";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
export const runtime = "nodejs";
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function GET(req: Request) {
  const user = await verifyAdmin(req.headers.get("authorization"));
  if (!user) return json({ error: "Sin permiso" }, 403);
  const params = new URL(req.url).searchParams, id = params.get("thread"), before = Number(params.get("before"));
  const cursor = params.get("cursor") || "";
  if (before > 0 && (!Number.isFinite(before) || !/^[a-zA-Z0-9_-]{1,128}$/.test(cursor))) return json({ error: "Cursor inválido." }, 400);
  const db = adminDb();
  try {
    if (params.get("summary") === "1") {
      const unread = await db.collection("whatsappThreads").where("unread", ">", 0).count().get();
      return json({ unread: unread.data().count });
    }
    if (params.has("phone")) {
      const phone = normalizeWhatsappPhone(params.get("phone")), from = whatsappConfig().phone;
      if (!phone || !from) return json({ threadId: null });
      const threadId = whatsappThreadKey(`whatsapp:${phone}`, `whatsapp:${from}`);
      const match = await db.doc(`whatsappThreads/${threadId}`).get();
      return json({ threadId: match.exists ? threadId : null });
    }
    if (id) {
      if (!/^[a-f0-9]{64}$/.test(id)) return json({ error: "Conversación inválida." }, 400);
      const ref = db.doc(`whatsappThreads/${id}`), snap = await ref.get();
      if (!snap.exists) return json({ error: "Conversación no encontrada." }, 404);
      let query = ref.collection("messages").orderBy("createdAt", "desc").orderBy(FieldPath.documentId(), "desc").limit(100);
      if (before > 0) query = query.startAfter(before, cursor);
      const messages = await query.get();
      return json({ thread: { ...snap.data(), id }, messages: messages.docs.map(d => ({ ...d.data(), id: d.id })).reverse(), hasMore: messages.size === 100 });
    }
    let query = db.collection("whatsappThreads").orderBy("updatedAt", "desc").orderBy(FieldPath.documentId(), "desc").limit(50);
    if (before > 0) query = query.startAfter(before, cursor);
    const threads = await query.get();
    return json({ config: whatsappConfig(), threads: threads.docs.map(d => ({ ...d.data(), id: d.id })), hasMore: threads.size === 50 });
  } catch { return json({ error: "No se pudieron cargar las conversaciones. Inténtalo de nuevo." }, 503); }
}
export async function POST(req: Request) {
  const user = await verifyAdmin(req.headers.get("authorization"));
  if (!user) return json({ error: "Sin permiso" }, 403);
  const payload = await req.json().catch(() => null), id = String(payload?.threadId || "");
  if (!/^[a-f0-9]{64}$/.test(id)) return json({ error: "Conversación inválida." }, 400);
  const limited = await rateLimit(`whatsapp-admin-${user.uid}`, 60, 60000);
  if (!limited.ok) return tooManyRequests(limited.retryAfterSec);
  try {
    const profile = (await adminDb().doc(`users/${user.uid}`).get()).data();
    return json(await actOnWhatsapp(id, String(payload.action || ""), payload, { uid: user.uid, email: user.email, name: String(profile?.name || user.name || "Equipo NOT") }));
  }
  catch (e) { return json({ error: e instanceof InboxError ? e.message : "No se pudo completar la acción. Actualiza la conversación antes de reintentar." }, e instanceof InboxError ? e.status : 503); }
}

