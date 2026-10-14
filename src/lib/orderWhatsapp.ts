import "server-only";
import { createHash } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import twilio from "twilio";
import { adminDb } from "./firebase/admin";
import { guestLinkForEmail } from "./guest";
import { siteBaseUrl } from "./site";
import { hasCurrentWhatsappConsent } from "./whatsappConsent";
import { whatsappAddress, canAdvanceWhatsappStatus } from "./communicationPolicy";
import { timeSlotLabel, validServiceDate } from "./serviceSchedule";
import { WHATSAPP_ACCOUNT, WHATSAPP_SENDER, whatsappTemplates, type WhatsappOrderEvent } from "./whatsappTemplates";
import type { Order } from "./types";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export const whatsappPreferenceKey = (phone: string) => hash(phone);
const MAX_EVENT_AGE = 24 * 60 * 60 * 1000;
export function whatsappAutomationEpoch(): number | null {
  const at = Date.parse(process.env.TWILIO_WHATSAPP_ORDERS_ACTIVATED_AT || "");
  return process.env.TWILIO_WHATSAPP_ORDERS_ENABLED === "true" && process.env.TWILIO_WHATSAPP_ENABLED === "true"
    && process.env.VERCEL_ENV === "production" && process.env.TWILIO_ACCOUNT_SID === WHATSAPP_ACCOUNT
    && !!process.env.TWILIO_AUTH_TOKEN && whatsappAddress(process.env.TWILIO_WHATSAPP_FROM) === WHATSAPP_SENDER
    && Number.isFinite(at) && at > 0 && at <= Date.now() && siteBaseUrl() === "https://www.notacroissant.com" ? at : null;
}
function eligible(o: Order) {
  const epoch = whatsappAutomationEpoch();
  const testTo = process.env.TWILIO_WHATSAPP_ORDERS_TEST_TO;
  return !!epoch && o.whatsappAutomationEpoch === epoch && o.createdAt >= epoch && o.createdAt <= Date.now()
    && o.notificationChannel === "whatsapp" && hasCurrentWhatsappConsent(o) && (o.locale === "en" || o.locale === "es")
    && (!testTo || whatsappAddress(testTo) === `whatsapp:${o.whatsappConsent?.phone}`)
    && !o.cancelledAt && o.paymentStatus !== "refunded";
}
function verifiedPayment(o: Order) {
  return o.paymentStatus === "paid" && !(o.balanceDueCents && o.balanceDueCents > 0) && o.totalCents > 0
    && !!o.paidAt && ["stripe", "manual"].includes(o.paidAtSource || "")
    && (!o.stripeInvoiceId || o.stripeInvoiceStatus === "void" || ["stripe", "external"].includes(o.stripeInvoicePaymentSource || ""))
    && !o.stripeInvoiceSyncReview && (o.paymentMethod !== "zelle" || !!o.whatsappBankVerifiedAt);
}
export function whatsappEventValid(o: Order, kind: WhatsappOrderEvent) {
  if (!eligible(o)) return false;
  if (kind === "order_received") return !o.confirmedDate && o.status === 0 && o.paymentStatus === "pending";
  if (kind === "payment_received") return verifiedPayment(o);
  if (!validServiceDate(o.confirmedDate) || !o.dateConfirmedAt) return false;
  if (kind === "date_confirmed") return o.status < 4;
  return kind === "pickup_ready" ? o.fulfillment === "pickup" && o.status === 2 : o.fulfillment === "delivery" && o.status === 3;
}
function scheduleKey(o: Order) { return `${o.confirmedDate || ""}:${o.confirmedTimeSlot || ""}:${o.fulfillment}`; }
function eventVersion(o: Order, kind: WhatsappOrderEvent) {
  return hash(JSON.stringify([kind, o.whatsappConsent, o.whatsappAutomationEpoch, o.locale, o.customerPhone, o.customerEmail,
    kind === "payment_received" ? [o.totalCents, o.paidAt, o.paidAtSource, o.whatsappBankVerifiedAt || null] : scheduleKey(o)]));
}
type Event = { orderId: string; kind: WhatsappOrderEvent; version: string; createdAt: number; status: string; pending: boolean; threadId?: string; messageId?: string };

/** Called inside the real order transaction, after its reads. Never scan orders to create events. */
export function queueOrderWhatsapp(tx: FirebaseFirestore.Transaction, before: Order | null, after: Order) {
  if (!eligible(after)) return;
  const kinds: WhatsappOrderEvent[] = [];
  if (!before) kinds.push("order_received");
  if (before && after.confirmedDate && (!before.dateConfirmedAt || scheduleKey(before) !== scheduleKey(after))) kinds.push("date_confirmed");
  if (before && !verifiedPayment(before) && verifiedPayment(after)) kinds.push("payment_received");
  if (before && before.status < after.status && after.status === 2 && after.fulfillment === "pickup") kinds.push("pickup_ready");
  if (before && before.status < after.status && after.status === 3 && after.fulfillment === "delivery") kinds.push("out_for_delivery");
  for (const kind of kinds) {
    if (!whatsappEventValid(after, kind)) continue;
    // Returning to the same date or status must not overwrite a previous provider attempt.
    const key = hash(kind === "date_confirmed" ? `${kind}:${scheduleKey(after)}` : kind);
    if (before?.whatsappQueuedEvents?.[key]) continue;
    const id = hash(`${after.id}:${key}`);
    tx.create(adminDb().doc(`whatsappOrderEvents/${id}`), { orderId: after.id, kind, version: eventVersion(after, kind), createdAt: Date.now(), status: "pending", pending: true });
    tx.update(adminDb().doc(`orders/${after.id}`), { [`whatsappQueuedEvents.${key}`]: true });
  }
}

/** Approval is checked with Twilio, not inferred from the saved submission status. */
export async function approvedWhatsappTemplates() {
  if (!whatsappAutomationEpoch()) return false;
  const authorization = `Basic ${Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64")}`;
  const checks = await Promise.allSettled(Object.entries(whatsappTemplates).flatMap(([kind, versions]) => Object.entries(versions).map(async ([language, t]) => {
    const get = async (suffix: string) => {
      const response = await fetch(`https://content.twilio.com/v1/Content/${t.sid}${suffix}`, { headers: { Authorization: authorization }, signal: AbortSignal.timeout(8000), cache: "no-store", redirect: "error" });
      if (!response.ok) return null;
      return response.json();
    };
    const [content, approval] = await Promise.all([get(""), get("/ApprovalRequests")]);
    return content?.account_sid === WHATSAPP_ACCOUNT && content?.sid === t.sid && content?.language === language
      && content?.friendly_name === `not_${kind}_${language}_v1` && content?.types?.["twilio/text"]?.body === t.body
      && approval?.whatsapp?.status === "approved" && approval?.whatsapp?.category === "UTILITY";
  })));
  return checks.length === 10 && checks.every(r => r.status === "fulfilled" && r.value === true);
}

export function whatsappOrderContent(o: Order, kind: WhatsappOrderEvent, link: string) {
  const locale = o.locale === "en" ? "en" : "es", en = locale === "en", t = whatsappTemplates[kind][locale];
  const clean = (v: string) => v.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  const variables: Record<string, string> = { "1": clean(o.customerName || (en ? "there" : "hola")), "2": clean(o.orderNum) };
  if (kind === "payment_received") variables["3"] = new Intl.NumberFormat(en ? "en-US" : "es-US", { style: "currency", currency: "USD" }).format(o.totalCents / 100);
  else if (kind !== "order_received") {
    variables["3"] = new Intl.DateTimeFormat(en ? "en-US" : "es-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${o.confirmedDate}T12:00:00Z`));
    // The requested slot never becomes a promise by falling back to timeSlot.
    if (o.confirmedTimeSlot) variables["3"] += ` · ${timeSlotLabel(o.confirmedTimeSlot, locale)}`;
    if (kind === "date_confirmed") { variables["4"] = o.fulfillment === "pickup" ? (en ? "Pickup" : "Recogida") : "Delivery"; variables["5"] = link; }
    else variables["4"] = link;
  }
  return { contentSid: t.sid, variables, body: t.body.replace(/\{\{(\d+)\}\}/g, (_, key) => variables[key]), locale };
}

async function dispatchEvent(id: string) {
  const db = adminDb(), ref = db.doc(`whatsappOrderEvents/${id}`);
  const event = (await ref.get()).data() as Event | undefined;
  if (!event?.pending || !whatsappAutomationEpoch()) return;
  const initial = (await db.doc(`orders/${event.orderId}`).get()).data() as Order | undefined;
  if (!initial) return;
  if (!await approvedWhatsappTemplates()) {
    // No attempt has happened. Remain pending only within the original event's lifetime.
    await ref.set({ blockedReason: "templates-not-approved-or-unavailable", checkedAt: Date.now() }, { merge: true });
    return;
  }
  const link = await guestLinkForEmail(event.orderId, initial.customerEmail || "") || `${siteBaseUrl()}/app/orders#order-${encodeURIComponent(event.orderId)}`;
  const reserved = await db.runTransaction(async tx => {
    const [saved, snap] = await tx.getAll(ref, db.doc(`orders/${event.orderId}`));
    const e = saved.data() as Event | undefined, o = snap.data() as Order | undefined, now = Date.now();
    if (!e?.pending || e.status !== "pending") return null;
    if (!o || !whatsappEventValid(o, e.kind) || eventVersion(o, e.kind) !== e.version || now - e.createdAt >= MAX_EVENT_AGE || e.createdAt > now || o.customerEmail !== initial.customerEmail) {
      tx.update(ref, { pending: false, status: "superseded", updatedAt: now }); return null;
    }
    const to = `whatsapp:${o.whatsappConsent!.phone}`, from = WHATSAPP_SENDER, threadId = hash(`${from}:${to}`), messageId = `auto_${id}`;
    const threadRef = db.doc(`whatsappThreads/${threadId}`), msgRef = threadRef.collection("messages").doc(messageId);
    const [thread, preference, message] = await tx.getAll(threadRef, db.doc(`whatsappPreferences/${whatsappPreferenceKey(o.whatsappConsent!.phone)}`), msgRef);
    if (preference.data()?.optedOut === true) { tx.update(ref, { pending: false, status: "opted-out", updatedAt: now }); return null; }
    if (message.exists || thread.data()?.sendingId) return null;
    const content = whatsappOrderContent(o, e.kind, link);
    const history = [{ status: "sending", at: now, source: "application" }];
    tx.create(msgRef, { direction: "out", automatic: true, senderName: "NOT · Automático", senderUid: "system", body: content.body, contentSid: content.contentSid, contentVariables: content.variables,
      locale: content.locale, orderId: e.orderId, orderNum: o.orderNum, eventId: id, status: "sending", providerSid: null, createdAt: now, updatedAt: now, statusHistory: history });
    tx.set(threadRef, { ...(thread.exists ? {} : { name: o.customerName, lastInboundAt: 0, lastInboundSid: "", unread: 0, assignedUid: null, assignedName: null }),
      phone: o.whatsappConsent!.phone, address: to, from, orderId: e.orderId, orderNum: o.orderNum, status: "open", sendingId: messageId, preview: content.body.slice(0, 160), updatedAt: now }, { merge: true });
    // No lease expiry or automatic retry is allowed past this durable boundary.
    tx.update(ref, { pending: false, status: "sending", threadId, messageId, attemptedAt: now, statusHistory: history });
    return { ...content, to, from, threadId, messageId };
  });
  if (!reserved) return;
  let status = "unknown", providerSid: string | null = null, errorCode: number | null = null;
  try {
    const client = twilio(process.env.TWILIO_ACCOUNT_SID!, process.env.TWILIO_AUTH_TOKEN!, { autoRetry: false, timeout: 15000 });
    const sent = await client.messages.create({ from: reserved.from, to: reserved.to, contentSid: reserved.contentSid, contentVariables: JSON.stringify(reserved.variables),
      statusCallback: `${siteBaseUrl()}/api/whatsapp/status?thread=${reserved.threadId}&message=${reserved.messageId}` });
    providerSid = sent.sid; status = sent.status; errorCode = sent.errorCode ?? null;
  } catch (error) {
    const e = error as { status?: number; code?: number };
    errorCode = typeof e.code === "number" ? e.code : null;
    if (e.status && e.status >= 400 && e.status < 500) status = "failed";
  }
  await db.runTransaction(async tx => {
    const threadRef = db.doc(`whatsappThreads/${reserved.threadId}`), msg = threadRef.collection("messages").doc(reserved.messageId);
    const [thread, message] = await tx.getAll(threadRef, msg), old = message.data();
    if (!old) return;
    const advance = ["sending", "unknown"].includes(old.status) || canAdvanceWhatsappStatus(old.status, status);
    const finalStatus = advance ? status : old.status;
    const update = { status: finalStatus, providerSid: old.providerSid || providerSid || null, errorCode: advance ? errorCode : old.errorCode ?? null, updatedAt: Date.now(),
      statusHistory: FieldValue.arrayUnion({ status, at: Date.now(), source: "provider-response", errorCode }) };
    tx.update(msg, update); tx.update(ref, update);
    if (finalStatus !== "unknown" && thread.data()?.sendingId === reserved.messageId) tx.update(threadRef, { sendingId: null });
    if (errorCode === 21610) tx.set(db.doc(`whatsappPreferences/${whatsappPreferenceKey(reserved.to.slice(9))}`), { optedOut: true, updatedAt: Date.now() }, { merge: true });
  });
}

export async function dispatchOrderWhatsapp(orderId: string) {
  if (!whatsappAutomationEpoch()) return;
  try {
    const rows = await adminDb().collection("whatsappOrderEvents").where("orderId", "==", orderId).get();
    for (const row of rows.docs.sort((a, b) => a.data().createdAt - b.data().createdAt)) if (row.data().pending) await dispatchEvent(row.id);
  } catch { console.error("[whatsapp-orders] Check the durable event and inbox; an uncertain attempt is never retried."); }
}
/** Recovery processes recorded transitions only; never creates notifications from historical orders. */
export async function dispatchPendingWhatsapp() {
  if (!whatsappAutomationEpoch()) return;
  const rows = await adminDb().collection("whatsappOrderEvents").where("pending", "==", true).limit(100).get();
  for (const row of rows.docs) { try { await dispatchEvent(row.id); } catch { console.error("[whatsapp-orders] Recovery event needs review."); } }
}
