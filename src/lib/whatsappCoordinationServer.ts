import "server-only";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import twilio from "twilio";
import { adminDb } from "./firebase/admin";
import type { Order } from "./types";
import { siteBaseUrl } from "./site";
import { InboxError, whatsappConfig, whatsappThreadKey } from "./whatsappInbox";
import { agentDisplayName } from "./whatsappWorkspace";
import { canAdvanceWhatsappStatus, replyWindowOpen, WHATSAPP_WINDOW_MS } from "./communicationPolicy";
import { WHATSAPP_ACCOUNT, WHATSAPP_SENDER } from "./whatsappTemplates";
import { coordinationMessage, coordinationOrderBlocker, type CoordinationLocale, type CoordinationPreview } from "./whatsappCoordination";
import templates from "./whatsappCoordinationTemplates.json";
import { auditLog, actorFrom } from "./audit";

type Actor = { uid: string; email?: string; name?: string };
type Row = FirebaseFirestore.DocumentData;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
function configured() {
  return whatsappConfig().ready && process.env.VERCEL_ENV === "production"
    && process.env.TWILIO_ACCOUNT_SID === WHATSAPP_ACCOUNT
    && `whatsapp:${whatsappConfig().phone}` === WHATSAPP_SENDER
    && siteBaseUrl() === "https://www.notacroissant.com";
}
function identity(order: Order) {
  const message = coordinationMessage(order);
  const threadId = message.phone ? whatsappThreadKey(`whatsapp:${message.phone}`, WHATSAPP_SENDER) : null;
  return { ...message, threadId, previewKey: hash(JSON.stringify([order.id, message.phone, message.locale, message.body, order.whatsappConsent, order.notificationChannel])) };
}
function validateOrderId(id: string) {
  if (!/^[\w-]{1,128}$/.test(id)) throw new InboxError("Pedido inválido.", 400);
}
async function contentRequest(path: string) {
  const response = await fetch(`https://content.twilio.com${path}`, {
    headers: { Authorization: `Basic ${Buffer.from(`${WHATSAPP_ACCOUNT}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64")}` },
    signal: AbortSignal.timeout(8000), cache: "no-store", redirect: "error",
  });
  if (!response.ok) throw new InboxError("No se pudo comprobar la aprobación de WhatsApp. Inténtalo de nuevo.", 503);
  return response.json();
}
/** Check the actual language, text, account and utility approval, not just an env SID. */
export async function approvedCoordinationTemplate(locale: CoordinationLocale): Promise<string> {
  const expected = templates[locale];
  let path = "/v1/Content?PageSize=100";
  for (let page = 0; page < 10; page++) {
    const result = await contentRequest(path);
    const matches = (result.contents || []).filter((row: Row) => row.friendly_name === expected.name);
    for (const row of matches) {
      if (row.account_sid !== WHATSAPP_ACCOUNT || row.language !== locale || row.types?.["twilio/text"]?.body !== expected.body || !/^HX[a-f0-9]{32}$/.test(row.sid)) continue;
      const approval = await contentRequest(`/v1/Content/${row.sid}/ApprovalRequests`);
      if (approval.account_sid === WHATSAPP_ACCOUNT && approval.sid === row.sid && approval.whatsapp?.name === expected.name
        && approval.whatsapp?.status === "approved" && approval.whatsapp?.category === "UTILITY") return row.sid;
    }
    const next = result.meta?.next_page_url;
    if (!next) break;
    const url = new URL(next);
    if (url.origin !== "https://content.twilio.com" || url.pathname !== "/v1/Content") break;
    path = `${url.pathname}${url.search}`;
  }
  throw new InboxError(`El mensaje en ${locale === "es" ? "español" : "inglés"} todavía no está aprobado por WhatsApp. Mientras tanto, usa correo o llamada.`, 409);
}
function conversationBlocker(thread: Row | undefined, preference: Row | undefined, latest: Row | undefined, lastMessage: Row | undefined, actor: Actor, now: number) {
  if (preference?.optedOut) return "El cliente pidió no recibir WhatsApp. Usa correo o llamada.";
  if (thread?.sendingId) return "Hay un envío pendiente de confirmar. Revisa la conversación antes de enviar otro.";
  if (thread?.assignedUid && thread.assignedUid !== actor.uid) return `Esta conversación la está atendiendo ${thread.assignedName || "otra persona"}. Ábrela para coordinar con el equipo.`;
  if (replyWindowOpen(thread?.lastInboundAt, now)) return "El cliente ya escribió. Abre la conversación para responderle directamente.";
  if (latest && lastMessage && !["failed", "undelivered"].includes(lastMessage.status)
    && (lastMessage.status === "unknown" || lastMessage.status === "sending" || now - latest.createdAt < WHATSAPP_WINDOW_MS)) {
    return ["unknown", "sending"].includes(lastMessage.status) ? "El envío anterior sigue pendiente de confirmar. Revisa su estado en la conversación." : "Ya iniciaste la coordinación de este pedido en las últimas 24 horas. Puedes revisar el mensaje en la conversación.";
  }
  return "";
}
export async function coordinationPreview(id: string, actor: Actor): Promise<CoordinationPreview> {
  validateOrderId(id);
  const db = adminDb(), snap = await db.doc(`orders/${id}`).get();
  if (!snap.exists) throw new InboxError("Pedido no encontrado.", 404);
  const order = { ...snap.data(), id } as Order, info = identity(order);
  let reason = coordinationOrderBlocker(order), lastStatus: string | undefined;
  if (info.threadId && info.phone) {
    const [thread, preference, latest] = await db.getAll(db.doc(`whatsappThreads/${info.threadId}`), db.doc(`whatsappPreferences/${hash(info.phone)}`), db.doc(`whatsappCoordinations/${id}`));
    const last = latest.data();
    const message = last ? (await db.doc(`whatsappThreads/${last.threadId}/messages/${last.messageId}`).get()).data() : undefined;
    lastStatus = message?.status;
    reason ||= conversationBlocker(thread.data(), preference.data(), last, message, actor, Date.now());
  }
  if (!reason && !configured()) reason = "WhatsApp no está disponible para enviar desde este entorno. Usa correo o llamada.";
  if (!reason && info.locale) {
    try { await approvedCoordinationTemplate(info.locale); }
    catch (error) { reason = error instanceof InboxError ? error.message : "No se pudo comprobar WhatsApp. Inténtalo de nuevo."; }
  }
  return { locale: info.locale, body: info.body, phone: info.phone, previewKey: info.previewKey, threadId: info.threadId, canSend: !reason, reason, ...(lastStatus ? { lastStatus } : {}) };
}
async function existingResult(operation: Row, actor: Actor, previewKey: string) {
  if (operation.actorUid !== actor.uid || operation.previewKey !== previewKey) throw new InboxError("Identificador de envío ya utilizado.");
  const message = await adminDb().doc(`whatsappThreads/${operation.threadId}/messages/${operation.messageId}`).get();
  return { ok: true, duplicate: true, threadId: operation.threadId as string, status: String(message.data()?.status || "unknown") };
}
export async function sendCoordination(id: string, payload: Record<string, unknown>, actor: Actor) {
  validateOrderId(id);
  const requestId = String(payload.requestId || ""), previewKey = String(payload.previewKey || "");
  if (!/^[a-f0-9-]{36}$/i.test(requestId) || !/^[a-f0-9]{64}$/.test(previewKey)) throw new InboxError("Revisa el mensaje antes de enviarlo.", 400);
  const db = adminDb(), orderRef = db.doc(`orders/${id}`), operationRef = db.doc(`whatsappCoordinationOperations/${id}_${requestId}`);
  const existing = await operationRef.get();
  if (existing.exists) return existingResult(existing.data()!, actor, previewKey);
  if (!configured()) throw new InboxError("WhatsApp no está disponible para enviar desde este entorno.", 503);
  const initial = await orderRef.get();
  if (!initial.exists) throw new InboxError("Pedido no encontrado.", 404);
  const initialOrder = { ...initial.data(), id } as Order, initialInfo = identity(initialOrder);
  const initialBlocker = coordinationOrderBlocker(initialOrder);
  if (initialBlocker) throw new InboxError(initialBlocker);
  if (initialInfo.previewKey !== previewKey) throw new InboxError("Los datos del pedido cambiaron. Revisa de nuevo el mensaje.");
  const contentSid = await approvedCoordinationTemplate(initialInfo.locale!);
  const threadId = initialInfo.threadId!, ref = db.doc(`whatsappThreads/${threadId}`), msgRef = ref.collection("messages").doc(requestId);
  const latestRef = db.doc(`whatsappCoordinations/${id}`), now = Date.now();
  const reserved = await db.runTransaction(async tx => {
    const [orderSnap, operation, thread, preference, latest, message] = await tx.getAll(orderRef, operationRef, ref, db.doc(`whatsappPreferences/${hash(initialInfo.phone!)}`), latestRef, msgRef);
    if (operation.exists) return { send: false as const, operation: operation.data()! };
    if (!orderSnap.exists) throw new InboxError("Pedido no encontrado.", 404);
    const order = { ...orderSnap.data(), id } as Order, info = identity(order);
    const blocker = coordinationOrderBlocker(order);
    if (blocker) throw new InboxError(blocker);
    if (info.previewKey !== previewKey) throw new InboxError("Los datos del pedido cambiaron. Revisa de nuevo el mensaje.");
    const last = latest.data(), lastMessage = last ? (await tx.get(db.doc(`whatsappThreads/${last.threadId}/messages/${last.messageId}`))).data() : undefined;
    const reason = conversationBlocker(thread.data(), preference.data(), last, lastMessage, actor, now);
    if (reason) throw new InboxError(reason);
    if (message.exists) throw new InboxError("Identificador de envío ya utilizado.");
    tx.create(msgRef, { direction: "out", body: info.body, createdAt: now, updatedAt: now, status: "sending", providerSid: null,
      senderUid: actor.uid, senderName: agentDisplayName(actor.name), coordination: true, automatic: false,
      contentSid, contentVariables: info.variables, locale: info.locale, orderId: id, orderNum: String(order.orderNum || id),
      statusHistory: [{ status: "sending", at: now, source: "reservation" }] });
    tx.create(operationRef, { actorUid: actor.uid, previewKey, threadId, messageId: requestId, createdAt: now });
    tx.set(latestRef, { threadId, messageId: requestId, createdAt: now });
    tx.set(ref, { ...(thread.exists ? {} : { name: order.customerName || info.phone, unread: 0, lastInboundAt: 0, lastInboundSid: "" }),
      phone: info.phone, address: `whatsapp:${info.phone}`, from: WHATSAPP_SENDER, status: "open", sendingId: requestId,
      assignedUid: actor.uid, assignedName: agentDisplayName(actor.name), orderId: id, orderNum: String(order.orderNum || id),
      customerKey: null, customerSelectedBy: null, customerSelectedAt: null, preview: info.body.slice(0, 160), updatedAt: now }, { merge: true });
    return { send: true as const, info };
  });
  if (!reserved.send) return existingResult(reserved.operation, actor, previewKey);
  let result: { status: string; sid: string | null; errorCode: number | null };
  try {
    const sent = await twilio(WHATSAPP_ACCOUNT, process.env.TWILIO_AUTH_TOKEN!, { autoRetry: false, timeout: 15000 }).messages.create({
      from: WHATSAPP_SENDER, to: `whatsapp:${reserved.info.phone}`, contentSid, contentVariables: JSON.stringify(reserved.info.variables),
      statusCallback: `${siteBaseUrl()}/api/whatsapp/status?thread=${threadId}&message=${requestId}`,
    });
    result = { status: sent.status, sid: sent.sid, errorCode: sent.errorCode || null };
  } catch (error) {
    const status = Number((error as { status?: number }).status);
    result = { status: status >= 400 && status < 500 ? "failed" : "unknown", sid: null, errorCode: Number((error as { code?: number }).code) || null };
  }
  // Once reserved, never retry the provider automatically. A signed callback may
  // arrive before this response or resolve a timeout: do not regress its status.
  const status = await db.runTransaction(async tx => {
    const [thread, message] = await tx.getAll(ref, msgRef), previous = message.data()!;
    const final = ["sending", "unknown"].includes(previous.status) || canAdvanceWhatsappStatus(previous.status, result.status) ? result.status : previous.status;
    tx.update(msgRef, { status: final, providerSid: previous.providerSid || result.sid, errorCode: final === result.status ? result.errorCode : previous.errorCode || null,
      updatedAt: Date.now(), statusHistory: FieldValue.arrayUnion({ status: result.status, at: Date.now(), source: "provider-response", errorCode: result.errorCode }) });
    if (thread.data()?.sendingId === requestId && final !== "unknown") tx.update(ref, { sendingId: null });
    if (result.errorCode === 21610) tx.set(db.doc(`whatsappPreferences/${hash(reserved.info.phone!)}`), { optedOut: true, updatedAt: Date.now(), source: "provider" }, { merge: true });
    return String(final);
  });
  await auditLog({ action: "whatsapp.manage", actor: actorFrom(actor), summary: "Inició coordinación por WhatsApp", meta: { threadId, orderId: id, locale: reserved.info.locale, messageId: requestId, status } });
  return { ok: true, status, threadId };
}
