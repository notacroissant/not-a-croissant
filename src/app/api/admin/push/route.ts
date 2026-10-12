import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { dispatchWebPush, parsePushSubscription, subscriptionKey, webPushConfigured } from "@/lib/adminWebPush";
export const runtime = "nodejs";
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
export async function GET(req: Request) {
  const user = await verifyAdmin(req.headers.get("authorization"));
  if (!user) return json({ error: "Sin permiso" }, 403);
  const devices = await adminDb().collection("adminWebPushSubscriptions").where("uid", "==", user.uid).get();
  return json({ configured: webPushConfigured(), publicKey: process.env.WEB_PUSH_PUBLIC_KEY || "", devices: devices.size });
}
export async function POST(req: Request) {
  const user = await verifyAdmin(req.headers.get("authorization"));
  if (!user) return json({ error: "Sin permiso" }, 403);
  if (!webPushConfigured()) return json({ error: "Los avisos móviles aún no están configurados." }, 503);
  const data = await req.json().catch(() => null);
  const subscription = parsePushSubscription(data?.subscription);
  if (!subscription) return json({ error: "No se pudo validar este dispositivo." }, 400);
  const id = subscriptionKey(subscription.endpoint), ref = adminDb().doc(`adminWebPushSubscriptions/${id}`);
  if (data.action === "test") {
    const row = (await ref.get()).data();
    if (row?.uid !== user.uid) return json({ error: "Activa primero los avisos en este dispositivo." }, 403);
    const result = await dispatchWebPush("NOT · Avisos activados", "Este dispositivo ya puede recibir pedidos y mensajes de WhatsApp.", { url: "/app/admin?s=whatsapp", tag: `test-${Date.now()}` }, id);
    return result.sent ? json({ ok: true }) : json({ error: "El servicio no pudo entregar la prueba. Vuelve a activar los avisos." }, 502);
  }
  await ref.set({ uid: user.uid, subscription, updatedAt: Date.now(), device: String(data.device || "Dispositivo").slice(0, 80) });
  return json({ ok: true });
}
export async function DELETE(req: Request) {
  const user = await verifyAdmin(req.headers.get("authorization"));
  if (!user) return json({ error: "Sin permiso" }, 403);
  const data = await req.json().catch(() => null), subscription = parsePushSubscription(data?.subscription);
  if (!subscription) return json({ error: "Dispositivo inválido." }, 400);
  const ref = adminDb().doc(`adminWebPushSubscriptions/${subscriptionKey(subscription.endpoint)}`);
  await adminDb().runTransaction(async tx => { const row = (await tx.get(ref)).data(); if (row?.uid === user.uid) tx.delete(ref); });
  return json({ ok: true });
}
