import "server-only";
import { createHash } from "node:crypto";
import twilio from "twilio";
import { adminDb } from "./firebase/admin";
import { siteBaseUrl } from "./site";
import { canAdvanceWhatsappStatus, replyWindowOpen, whatsappAddress } from "./communicationPolicy";
import { agentDisplayName } from "./whatsappWorkspace";
import { sendAdminPush } from "./push";
import { auditLog, actorFrom } from "./audit";

export interface WhatsappThread {
  id: string; name: string; phone: string; preview: string; updatedAt: number;
  lastInboundAt: number; lastInboundSid: string; unread: number; status: "open" | "resolved";
  assignedUid: string | null; assignedName: string | null; sendingId: string | null;
  orderId?: string | null; orderNum?: string | null;
}
export interface WhatsappMessage {
  id: string; direction: "in" | "out"; body: string; createdAt: number; status: string;
  senderName?: string; mediaCount?: number; providerSid?: string | null;
  automatic?: boolean; orderNum?: string; errorCode?: number | null;
  statusHistory?: { status: string; at: number; errorCode?: number | null; source: string }[];
}
export function whatsappConfig() {
  const from = whatsappAddress(process.env.TWILIO_WHATSAPP_FROM);
  const credentials = !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
  const enabled = process.env.TWILIO_WHATSAPP_ENABLED === "true";
  return { ready: !!from && credentials && enabled, phone: from?.slice(9) || "", credentials, enabled, sender: !!from,
    orderAutomationEnabled: process.env.TWILIO_WHATSAPP_ORDERS_ENABLED === "true",
    incomingUrl: `${siteBaseUrl()}/api/whatsapp/incoming`, statusUrl: `${siteBaseUrl()}/api/whatsapp/status` };
}
export const whatsappThreadKey = (from: string, to: string) => createHash("sha256").update(`${to}:${from}`).digest("hex");
export class InboxError extends Error { constructor(message: string, public status = 409) { super(message); } }

export async function saveIncomingWhatsapp(form: URLSearchParams) {
  const from = whatsappAddress(form.get("From")), to = whatsappAddress(form.get("To")), sid = form.get("MessageSid") || "";
  const config = whatsappConfig();
  if (!from || !to || to !== whatsappAddress(process.env.TWILIO_WHATSAPP_FROM) || !/^(?:SM|MM)[0-9a-f]{32}$/i.test(sid)) throw new InboxError("Mensaje inválido.", 400);
  const id = whatsappThreadKey(from, to), db = adminDb(), ref = db.doc(`whatsappThreads/${id}`), msg = ref.collection("messages").doc(sid);
  const body = String(form.get("Body") || "").slice(0, 4096), name = String(form.get("ProfileName") || from.slice(9)).slice(0, 100);
  const mediaCount = Math.min(10, Math.max(0, Number(form.get("NumMedia")) || 0)), now = Date.now();
  const created = await db.runTransaction(async tx => {
    const [existing, thread] = await Promise.all([tx.get(msg), tx.get(ref)]);
    if (existing.exists) return false;
    const row = thread.data();
    tx.create(msg, { direction: "in", body, mediaCount, createdAt: now, status: "received", providerSid: sid });
    if (["STOP", "STOPALL", "BAJA", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"].includes(body.trim().toUpperCase())) {
      const key = createHash("sha256").update(from.slice(9)).digest("hex");
      tx.set(db.doc(`whatsappPreferences/${key}`), { optedOut: true, updatedAt: now, source: "inbound", providerSid: sid }, { merge: true });
    }
    tx.set(ref, { name, phone: from.slice(9), address: from, from: to, preview: body.slice(0, 160) || `${mediaCount} adjunto(s)`, updatedAt: now, lastInboundAt: now, lastInboundSid: sid,
      unread: Number(row?.unread || 0) + 1, status: "open", ...(row ? {} : { assignedUid: null, assignedName: null, sendingId: null, orderId: null, orderNum: null }) }, { merge: true });
    return true;
  });
  // Await delivery before acknowledging the webhook: serverless must not discard it.
  if (created && config.sender) await sendAdminPush(`WhatsApp · ${name}`, body.slice(0, 180) || "Has recibido un adjunto.", { url: `/app/admin?s=whatsapp&thread=${id}`, type: "whatsapp", tag: sid });
  return { id, created };
}

export async function actOnWhatsapp(id: string, action: string, payload: Record<string, unknown>, actor: { uid: string; email?: string; name?: string }) {
  const db = adminDb(), ref = db.doc(`whatsappThreads/${id}`), name = agentDisplayName(actor.name);
  if (action === "reply") return replyWhatsapp(id, payload, actor);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref), row = snap.data();
    if (!row) throw new InboxError("Conversación no encontrada.", 404);
    if (row.sendingId) throw new InboxError("Hay un envío en curso o pendiente de revisar.");
    if (action === "claim" || action === "takeover") {
      if (action === "claim" && row.assignedUid && row.assignedUid !== actor.uid) throw new InboxError(`Ya la está atendiendo ${row.assignedName || "otra persona"}.`);
      tx.update(ref, { assignedUid: actor.uid, assignedName: name });
    } else if (action === "release") {
      if (row.assignedUid !== actor.uid) throw new InboxError("Sólo quien atiende la conversación puede liberarla.");
      tx.update(ref, { assignedUid: null, assignedName: null });
    } else if (action === "resolve") {
      if (row.assignedUid !== actor.uid) throw new InboxError("Pulsa Atender antes de resolverla.");
      if (payload.lastInboundSid !== row.lastInboundSid) throw new InboxError("Ha llegado otro mensaje. Revísalo antes de resolver.");
      tx.update(ref, { status: "resolved", unread: 0, assignedUid: null, assignedName: null });
    } else if (action === "reopen") tx.update(ref, { status: "open" });
    else if (action === "unlink") tx.update(ref, { orderId: null, orderNum: null, customerKey: null, customerSelectedBy: null, customerSelectedAt: null });
    else if (action === "link") {
      const orderId = String(payload.orderId || "");
      if (!/^[\w-]{1,128}$/.test(orderId)) throw new InboxError("Pedido inválido.", 400);
      const order = (await tx.get(db.doc(`orders/${orderId}`))).data();
      if (!order) throw new InboxError("Pedido no encontrado.", 404);
      tx.update(ref, { orderId, orderNum: String(order.orderNum || orderId), customerKey: null, customerSelectedBy: null, customerSelectedAt: null });
    } else throw new InboxError("Acción inválida.", 400);
  });
  await auditLog({ action: "whatsapp.manage", actor: actorFrom(actor), summary: `WhatsApp: ${action}`, meta: { threadId: id } });
  return { ok: true };
}

async function replyWhatsapp(id: string, payload: Record<string, unknown>, actor: { uid: string; email?: string; name?: string }) {
  if (!whatsappConfig().ready) throw new InboxError("Completa la activación de WhatsApp antes de enviar.", 503);
  const text = String(payload.body || "").trim(), requestId = String(payload.requestId || "");
  if (!text || text.length > 1600 || !/^[a-f0-9-]{36}$/i.test(requestId)) throw new InboxError("Revisa el mensaje (máximo 1600 caracteres).", 400);
  // Staff identity stays in internal metadata; never append it to customer messages.
  const body = text;
  const db = adminDb(), ref = db.doc(`whatsappThreads/${id}`), msgRef = ref.collection("messages").doc(requestId), now = Date.now();
  const reserved = await db.runTransaction(async tx => {
    const [snap, message] = await Promise.all([tx.get(ref), tx.get(msgRef)]), row = snap.data();
    if (!row) throw new InboxError("Conversación no encontrada.", 404);
    if (message.exists) {
      const existing = message.data()!;
      if (existing.body !== body || existing.senderUid !== actor.uid) throw new InboxError("Identificador de envío ya utilizado.");
      return { send: false, row, status: String(existing.status) };
    }
    if (row.assignedUid !== actor.uid) throw new InboxError("Pulsa Atender antes de responder.");
    if (row.sendingId) throw new InboxError("Ya hay un envío pendiente en esta conversación.");
    if (row.status !== "open") throw new InboxError("Reabre la conversación para responder.");
    if (payload.lastInboundSid !== row.lastInboundSid) throw new InboxError("Ha llegado otro mensaje. Léelo antes de responder.");
    if (!replyWindowOpen(row.lastInboundAt, now)) throw new InboxError("Han pasado 24 horas. Espera un mensaje nuevo del cliente o usa una plantilla aprobada en Twilio.");
    tx.create(msgRef, { direction: "out", body, createdAt: now, status: "sending", providerSid: null, senderUid: actor.uid, senderName: agentDisplayName(actor.name) });
    tx.update(ref, { sendingId: requestId });
    return { send: true, row, status: "sending" };
  });
  if (!reserved.send) return { ok: true, duplicate: true, status: reserved.status };
  const client = twilio(process.env.TWILIO_ACCOUNT_SID!, process.env.TWILIO_AUTH_TOKEN!, { autoRetry: false, timeout: 15000 });
  let sent: { sid: string; status: string };
  try {
    sent = await client.messages.create({ from: reserved.row.from, to: reserved.row.address, body, statusCallback: `${siteBaseUrl()}/api/whatsapp/status?thread=${id}&message=${requestId}` });
  } catch (error) {
    const code = Number((error as { status?: number }).status), definite = code >= 400 && code < 500;
    await db.runTransaction(async tx => { const row = (await tx.get(ref)).data(); tx.set(msgRef, { status: definite ? "failed" : "unknown", updatedAt: Date.now() }, { merge: true }); if (definite && row?.sendingId === requestId) tx.update(ref, { sendingId: null }); });
    throw new InboxError(definite ? "Twilio rechazó el mensaje. Revisa la activación del número." : "No podemos confirmar el envío. Revisa Twilio antes de intentar otro mensaje para evitar duplicados.", 502);
  }
  // A storage failure after provider acceptance must never cause a second send.
  await db.runTransaction(async tx => {
    const [thread, message] = await Promise.all([tx.get(ref), tx.get(msgRef)]), row = thread.data(), previous = message.data();
    tx.set(msgRef, { providerSid: sent.sid, status: canAdvanceWhatsappStatus(previous?.status || "", sent.status) ? sent.status : previous?.status || sent.status, updatedAt: Date.now() }, { merge: true });
    if (row?.sendingId === requestId) tx.update(ref, { sendingId: null, preview: body.slice(0, 160), updatedAt: Date.now(), ...(row.lastInboundSid === reserved.row.lastInboundSid ? { unread: 0 } : {}) });
  });
  await auditLog({ action: "whatsapp.reply", actor: actorFrom(actor), summary: "Respondió por WhatsApp", meta: { threadId: id, providerSid: sent.sid } });
  return { ok: true, status: sent.status };
}


