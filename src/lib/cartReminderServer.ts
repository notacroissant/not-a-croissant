import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Firestore, Transaction } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "./firebase/admin";
import { estaApagado } from "./correos";
import { normalizeNewsletterEmail, subscriberId, subscriberStatus } from "./newsletter";
import type { Locale } from "./i18n";

const DAY = 86_400_000;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const version = "checkout-cart-v1";
export type CartConsent = { uid: string; id: string; requestedAt: number; version: string };
type Reminder = CartConsent & { locale: Locale; recipientHash: string; dueAt: number };
const pending = (db: Firestore, uid: string) => db.collection("cartReminders").doc(hash(uid));

async function acceptsReminder(tx: Transaction, db: Firestore, email: string, requestedAt: number) {
  const [config, store, sub] = await tx.getAll(db.doc("config/emails"), db.doc("config/store"), db.doc("subscribers/" + subscriberId(email)));
  const data = sub.data();
  return !estaApagado(config.data() ?? {}, "recordatorio-carrito")
    && (config.data()?.cartPausedAt ?? 0) < requestedAt && store.data()?.preordersOpen !== false
    && (!data || (subscriberStatus(data) === "active" && normalizeNewsletterEmail(data.email) === email
      && (data.unsubscribedAt ?? 0) < requestedAt));
}

// Only the verified identity is used. Never persist cart contents or sign anyone up to the newsletter.
export async function cartPreference(uid: string, email: string, action: "check" | "request" | "cancel", locale: Locale) {
  const db = adminDb(), ref = pending(db, uid);
  if (action === "cancel") {
    await ref.delete();
    return { available: true, checked: false };
  }
  return db.runTransaction(async tx => {
    const saved = (await tx.get(ref)).data() as Reminder | undefined;
    const now = Date.now();
    const checked = !!saved && saved.uid === uid && saved.recipientHash === hash(email) && saved.version === version && saved.dueAt > now - DAY;
    const available = await acceptsReminder(tx, db, email, checked ? saved.requestedAt : now)
      && ((await tx.get(db.doc("commercialLimits/" + hash(email)))).data()?.until ?? 0) <= now;
    if (!available || checked || action === "check") return { available, checked: checked && available };
    const next: Reminder = { uid, id: randomUUID(), requestedAt: now, version, locale, recipientHash: hash(email), dueAt: now + DAY };
    tx.set(ref, next);
    return { available: true, checked: true };
  });
}

async function currentEmail(uid: string) {
  try {
    const user = await adminAuth().getUser(uid);
    return user.emailVerified && !user.disabled ? normalizeNewsletterEmail(user.email) : null;
  } catch (error) {
    if ((error as { code?: string }).code === "auth/user-not-found") return null;
    throw error;
  }
}

// Check both account orders and guest/manual orders under the same address.
// Compare normalized addresses in memory so historical mixed-case contacts are covered.
async function stillRequested(tx: Transaction, db: Firestore, email: string, consent: CartConsent, now: number) {
  const row = (await tx.get(pending(db, consent.uid))).data() as Reminder | undefined;
  if (!row || row.version !== version || row.id !== consent.id || row.uid !== consent.uid
    || row.recipientHash !== hash(email) || row.requestedAt !== consent.requestedAt
    || row.dueAt !== row.requestedAt + DAY || now < row.dueAt || now >= row.dueAt + DAY
    || !await acceptsReminder(tx, db, email, row.requestedAt)) return false;
  for (const field of ["createdAt", "paidAt"]) {
    const orders = await tx.get(db.collection("orders").where(field, ">=", row.requestedAt).select("userId", "customerEmail").limit(501));
    if (orders.size > 500 || orders.docs.some(doc => doc.get("userId") === row.uid || normalizeNewsletterEmail(doc.get("customerEmail")) === email)) return false;
  }
  return true;
}

// Serialize all commercial sends per recipient, including concurrent campaigns.
// An uncertain provider response consumes the slot. Only that same delivery may retry.
export async function reserveCommercialDelivery(to: string, deliveryId: string, consent?: CartConsent) {
  const email = normalizeNewsletterEmail(to);
  if (!email || (consent && await currentEmail(consent.uid) !== email)) return false;
  const db = adminDb(), ref = db.doc("commercialLimits/" + hash(email));
  return db.runTransaction(async tx => {
    const now = Date.now(), prior = (await tx.get(ref)).data();
    if (prior && prior.until > now && prior.deliveryId !== deliveryId) return false;
    if (consent && !await stillRequested(tx, db, email, consent, now)) return false;
    if (!prior) {
      // Include campaigns sent before the limit was introduced.
      const history = await tx.get(db.collection("emailDeliveries").where("to", "==", email)
        .select("newsletter.kind", "campaignId", "sentAt", "deliveredAt", "createdAt", "status", "mayHaveBeenSent"));
      if (history.docs.some(doc => {
        const r = doc.data();
        return doc.id !== deliveryId && (r.newsletter?.kind === "marketing" || r.campaignId)
          && (r.sentAt || r.deliveredAt || r.mayHaveBeenSent || ["sending", "unknown", "sent", "delivered"].includes(r.status))
          && (r.sentAt || r.deliveredAt || r.createdAt) > now - 30 * DAY;
      })) return false;
    }
    tx.set(ref, { deliveryId, until: now + 30 * DAY });
    return true;
  });
}

export async function processCartReminders(deadline: number, send: (email: string, locale: Locale, consent: CartConsent) => Promise<void>) {
  const db = adminDb();
  const due = await db.collection("cartReminders").where("dueAt", "<=", Date.now()).orderBy("dueAt").limit(10).get();
  for (const doc of due.docs) {
    if (Date.now() > deadline - 17_000) break;
    const { uid, id, requestedAt, version, locale, dueAt, recipientHash } = doc.data() as Reminder;
    const consent = { uid, id, requestedAt, version };
    const email = Date.now() < dueAt + DAY ? await currentEmail(uid) : null;
    if (email && hash(email) === recipientHash && await db.runTransaction(tx => stillRequested(tx, db, email, consent, Date.now()), { readOnly: true })) {
      await send(email, locale, consent);
    }
    await db.runTransaction(async tx => {
      if ((await tx.get(doc.ref)).data()?.id === id) tx.delete(doc.ref);
    });
  }
}
