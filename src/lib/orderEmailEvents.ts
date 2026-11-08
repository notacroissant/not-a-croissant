import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { adminDb } from "./firebase/admin";
import type { Order } from "./types";
import type { Locale } from "./i18n";
import { namedEmailId } from "./emailDelivery";
import { orderHasFrozenClassics } from "./frozenBakeGuide";

export type OrderEmailKind = "payment-confirmed" | "unpaid-expired";
type Event = { orderId: string; kind: OrderEmailKind; to: string; orderNum: string; locale: Locale; amountCents: number; hasFrozenClassics?: boolean; createdAt: number; pending: boolean; attempts: number; nextAttemptAt: number; leaseUntil?: number; attempt?: string };
export const orderEmailEventId = (orderId: string, kind: OrderEmailKind) => createHash("sha256").update(`${kind}:${orderId}`).digest("hex");

/** Call only on the state transition, in the same transaction as the order.
 * No historical scan or browser return is needed to generate the message. */
export function queueOrderEmail(tx: FirebaseFirestore.Transaction, order: Order, kind: OrderEmailKind) {
  if (!order.customerEmail) return;
  const now = Date.now();
  tx.set(adminDb().doc(`orderEmailEvents/${orderEmailEventId(order.id, kind)}`), {
    orderId: order.id, kind, to: order.customerEmail, orderNum: order.orderNum,
    locale: order.locale === "en" ? "en" : "es", amountCents: order.totalCents,
    hasFrozenClassics: orderHasFrozenClassics(order.items),
    createdAt: now, pending: true, attempts: 0, nextAttemptAt: now, leaseUntil: 0,
  });
}

/** The delivery record and Resend idempotency key are shared by every caller. */
export async function dispatchOrderEmail(orderId: string, kind: OrderEmailKind): Promise<void> {
  const db = adminDb(), ref = db.doc(`orderEmailEvents/${orderEmailEventId(orderId, kind)}`);
  const now = Date.now(), attempt = randomUUID();
  try {
    const event = await db.runTransaction(async tx => {
      const data = (await tx.get(ref)).data() as Event | undefined;
      if (!data?.pending || (data.leaseUntil ?? 0) > now || data.nextAttemptAt > now) return null;
      const order = (await tx.get(db.doc(`orders/${orderId}`))).data();
      const valid = order && (kind === "payment-confirmed"
        ? order.paymentStatus === "paid" && !order.cancelledAt
        : !!order.cancelledAt && !["paid", "refunded"].includes(order.paymentStatus));
      if (!valid) { tx.update(ref, { pending: false, status: "superseded", updatedAt: now }); return null; }
      tx.update(ref, { attempt, leaseUntil: now + 90_000, attempts: data.attempts + 1 });
      return data;
    });
    if (!event) return;
    const mailer = await import("./email");
    const mail = kind === "payment-confirmed"
      ? mailer.paymentConfirmedEmail(event.orderNum, event.amountCents, event.locale, event.hasFrozenClassics === true)
      : mailer.orderExpiredEmail(event.orderNum, event.locale);
    const dedupeKey = `order-event:${kind}:v1`;
    const sent = await mailer.sendEmail({ orderId, dedupeKey, to: event.to, ...mail });
    const delivery = (await db.doc(`emailDeliveries/${namedEmailId(orderId, dedupeKey)}`).get()).data();
    const disabled = delivery?.status === "disabled";
    const unsafeRetry = !!delivery?.providerId || (delivery?.mayHaveBeenSent && Date.now() - (delivery.firstAttemptAt ?? 0) >= 23 * 3_600_000);
    const exhausted = !sent && (event.attempts + 1 >= 6 || unsafeRetry);
    await db.runTransaction(async tx => {
      if ((await tx.get(ref)).data()?.attempt !== attempt) return;
      tx.update(ref, { pending: !sent && !exhausted && !disabled, status: sent ? "sent" : disabled ? "disabled" : exhausted ? "needs-review" : "pending",
        leaseUntil: 0, updatedAt: Date.now(), nextAttemptAt: Date.now() + Math.min(60, 2 ** event.attempts) * 60_000 });
    });
    if (!sent && !disabled) {
      const { notifyError } = await import("./notifyError");
      await notifyError("Correo de pedido pendiente", new Error("No se confirmó el envío. Revisa el historial de correos del panel; los reintentos mantienen la misma referencia."));
    }
  } catch {
    // The event remains durable even if the worker stops or the provider fails.
    console.error("[order-email] Event remains pending; check delivery history.");
  }
}

export async function retryOrderEmails() {
  const snap = await adminDb().collection("orderEmailEvents").where("pending", "==", true).limit(100).get();
  const due = snap.docs.map(d => d.data() as Event).filter(e => e.nextAttemptAt <= Date.now());
  for (let i = 0; i < due.length; i += 4) {
    await Promise.all(due.slice(i, i + 4).map(e => dispatchOrderEmail(e.orderId, e.kind)));
  }
  return { checked: snap.size, attempted: due.length };
}
