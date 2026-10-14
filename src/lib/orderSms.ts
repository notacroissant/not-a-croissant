import "server-only";
import twilio from "twilio";
import { createHash } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { guestLinkForEmail } from "./guest";
import { siteBaseUrl } from "./site";
import { normalizeSmsPhone, SMS_CONSENT_VERSION, smsDisclosure } from "./smsConsent";
import { orderSmsText, type OrderSmsEvent } from "./smsText";
import type { Order } from "./types";

export const smsPhoneKey = (phone: string) => createHash("sha256").update(phone).digest("hex");
type SmsConfig = { account: string; token: string; service: string; brand: string };
function config(): SmsConfig | null {
  const account = process.env.TWILIO_ACCOUNT_SID || "", token = process.env.TWILIO_AUTH_TOKEN || "";
  const service = process.env.TWILIO_MESSAGING_SERVICE_SID || "", brand = process.env.TWILIO_BRAND_REGISTRATION_SID || "";
  return /^AC[0-9a-f]{32}$/.test(account) && token && /^MG[0-9a-f]{32}$/.test(service) && /^BN[0-9a-f]{32}$/.test(brand) ? { account, token, service, brand } : null;
}
let approval: { key: string; until: number; verified: boolean } | undefined;

/** Disabled by default, production only, and verified against Twilio's actual campaign status. */
async function approvedClient() {
  const c = config();
  if (!c || process.env.TWILIO_SMS_ENABLED !== "true" || process.env.VERCEL_ENV !== "production") return null;
  const client = twilio(c.account, c.token, { timeout: 8000, autoRetry: false });
  const key = smsPhoneKey(JSON.stringify(c));
  if (!approval || approval.key !== key || approval.until <= Date.now()) {
    try {
      const campaigns = await client.messaging.v1.services(c.service).usAppToPerson.list({ limit: 20 });
      approval = { key, until: Date.now() + 60_000, verified: campaigns.some(r => r.accountSid === c.account && r.brandRegistrationSid === c.brand && r.messagingServiceSid === c.service && r.campaignStatus === "VERIFIED") };
    } catch { return null; }
  }
  return approval.verified ? { client, config: c } : null;
}
export async function orderSmsActive() { return !!await approvedClient(); }

export function hasCurrentSmsConsent(order: Order): boolean {
  if (order.notificationChannel !== undefined && order.notificationChannel !== "sms") return false;
  const c = order.smsConsent;
  return !!c && c.optedIn === true && c.purpose === "order-updates" && c.version === SMS_CONSENT_VERSION
    && (c.locale === "es" || c.locale === "en") && c.disclosure === smsDisclosure[c.locale]
    && ["/app/checkout", "/app/order"].includes(c.source) && Number.isFinite(c.capturedAt) && c.capturedAt > 0
    && normalizeSmsPhone(order.customerPhone || null) === c.phone;
}

/** One durable provider attempt per order event. Unknown results are never retried blindly. */
export async function sendOrderSms(orderId: string, event: OrderSmsEvent): Promise<boolean> {
  if (!config() || process.env.TWILIO_SMS_ENABLED !== "true" || process.env.VERCEL_ENV !== "production") return false;
  try {
    const db = adminDb(), orderRef = db.doc(`orders/${orderId}`);
    const initial = (await orderRef.get()).data() as Order | undefined;
    if (!initial || !hasCurrentSmsConsent(initial)) return false;
    const transport = await approvedClient();
    if (!transport) return false;
    const base = siteBaseUrl();
    if (!base.startsWith("https://")) return false;
    const link = await guestLinkForEmail(orderId, initial.customerEmail || "") || `${base}/app/orders#order-${encodeURIComponent(orderId)}`;
    const eventKey = event === "date-confirmed" ? `${event}:${initial.confirmedDate}:${initial.timeSlot || ""}` : event;
    const id = smsPhoneKey(JSON.stringify([orderId, eventKey]));
    const ref = db.doc(`smsDeliveries/${id}`);
    const claimed = await db.runTransaction(async tx => {
      const [snapshot, preference, previous] = await tx.getAll(orderRef, db.doc(`smsPreferences/${smsPhoneKey(initial.smsConsent!.phone)}`), ref);
      const current = snapshot.data() as Order | undefined;
      if (previous.exists || preference.data()?.optedOut === true || !current || !hasCurrentSmsConsent(current)
        || current.smsConsent!.phone !== initial.smsConsent!.phone || current.customerEmail !== initial.customerEmail
        || current.cancelledAt || current.paymentStatus === "refunded"
        || event === "date-confirmed" && (current.confirmedDate !== initial.confirmedDate || current.timeSlot !== initial.timeSlot)) return null;
      const body = orderSmsText(current, event, link);
      if (!body) return null;
      const payload = { orderId, event: eventKey, phone: current.smsConsent!.phone, body, status: "sending", providerSid: null, createdAt: Date.now(), updatedAt: Date.now(), errorCode: null };
      tx.create(ref, payload);
      return payload;
    });
    if (!claimed) return false;
    let status = "unknown", providerSid: string | null = null, errorCode: number | null = null;
    try {
      const message = await transport.client.messages.create({ to: claimed.phone, messagingServiceSid: transport.config.service, body: claimed.body, statusCallback: `${base}/api/sms/status?delivery=${id}` });
      providerSid = message.sid;
      status = ["failed", "undelivered"].includes(message.status) ? message.status : "accepted";
      errorCode = message.errorCode;
    } catch (error) {
      const e = error as { code?: number; status?: number };
      errorCode = typeof e.code === "number" ? e.code : null;
      // 4xx is a definite rejection; timeout/5xx may have accepted the request.
      if (e.status && e.status >= 400 && e.status < 500) status = "failed";
    }
    await db.runTransaction(async tx => {
      const row = (await tx.get(ref)).data();
      if (!row) return;
      // A fast delivery callback can arrive before create() finishes.
      if (["sending", "unknown"].includes(row.status)) tx.update(ref, { status, providerSid, errorCode, updatedAt: Date.now() });
      else if (providerSid && !row.providerSid) tx.update(ref, { providerSid });
      if (errorCode === 21610) tx.set(db.doc(`smsPreferences/${smsPhoneKey(claimed.phone)}`), { optedOut: true, updatedAt: Date.now() }, { merge: true });
    });
    return status === "accepted";
  } catch { console.error("[sms] order notification could not be completed"); return false; }
}

