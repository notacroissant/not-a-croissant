import "server-only";
import { createHash } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { hadConfirmedPayment, welcomeKeys, type CustomerIdentity } from "./customerPayment";
import type { Coupon } from "./types";

type Tx = FirebaseFirestore.Transaction;
type Account = { uid: string; email: string };
export type PromotionOrder = CustomerIdentity & {
  id: string; couponCode?: string | null; promotionClaimKeys?: unknown;
  paymentStatus?: string; totalCents?: number; chargedCents?: number; refundedCents?: number; paidAt?: number | null;
};
const noop = () => {};
export class PromotionReservationError extends Error {}
const idOk = (id: unknown): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id);
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const claimKeys = (code: string, identity: CustomerIdentity) => welcomeKeys(identity).map(key => hash(`coupon:${code}:${key}`));
const counter = (key: string) => adminDb().doc(`promotionCustomerUses/${key}`);
const read = (ref: FirebaseFirestore.DocumentReference, tx?: Tx | null) => tx ? tx.get(ref) : ref.get();

export type PromotionUsageCheck = {
  reason: string | null; keys: string[]; pendingOrderId?: string; releasedUses: number;
  applyReleases: () => void; reserve: () => void;
};

/** Paid uses plus live reservations share identity locks. An expired worker is fenced before quota is released. */
export async function checkPromotionUsage(coupon: Coupon, account: Account | null, tx?: Tx | null, orderId?: string, alreadyReleasedOrderIds: string[] = []): Promise<PromotionUsageCheck> {
  const result: PromotionUsageCheck = { reason: null, keys: [], releasedUses: 0, applyReleases: noop, reserve: noop };
  if (!coupon.perCustomerLimit || coupon.firstPurchaseOnly) return result;
  if (!account) return { ...result, reason: "Para esta promoción, inicia sesión con una cuenta y verifica tu correo." };
  const db = adminDb();
  const identity = { userId: account.uid, customerEmail: account.email.trim().toLowerCase() };
  const keys = claimKeys(coupon.code, identity);
  const markers: FirebaseFirestore.DocumentSnapshot[] = [];
  for (const key of keys) markers.push(await read(counter(key), tx));
  const history = new Map<string, FirebaseFirestore.DocumentData>();
  for (const [field, value] of [["userId", account.uid], ["customerEmail", identity.customerEmail]]) {
    const query = db.collection("orders").where(field, "==", value);
    const snap = tx ? await tx.get(query) : await query.get();
    for (const doc of snap.docs) if (doc.data().couponCode === coupon.code) history.set(doc.id, doc.data());
  }
  const consumed = Math.max([...history.values()].filter(hadConfirmedPayment).length,
    ...markers.map(s => Math.max(0, Number(s.data()?.consumedCount) || 0)));
  const pending = [...new Set(markers.flatMap(s => Array.isArray(s.data()?.pendingOrderIds) ? s.data()!.pendingOrderIds.filter(idOk) : []))] as string[];
  const live: string[] = [];
  const seals: FirebaseFirestore.DocumentReference[] = [];
  let review = false;
  for (const id of pending) {
    const order = await read(db.doc(`orders/${id}`), tx);
    if (order.exists) {
      const data = order.data()!;
      if (hadConfirmedPayment(data) || data.cancelledAt) continue;
      live.push(id); continue;
    }
    const requestKey = /^checkout_([a-f0-9]{64})$/.exec(id)?.[1];
    const ref = requestKey ? db.doc(`orderRequests/${requestKey}`) : null;
    const attempt = ref ? (await read(ref, tx)).data() : null;
    if (id !== orderId && ref && attempt && attempt.orderId === id && attempt.couponCode === coupon.code &&
      !attempt.response && typeof attempt.leaseUntil === "number" && Number.isFinite(attempt.leaseUntil) && attempt.leaseUntil <= Date.now()) {
      seals.push(ref); if (!alreadyReleasedOrderIds.includes(id)) result.releasedUses++; continue;
    }
    if (attempt?.response && attempt.status >= 400 && !attempt.couponCode) continue;
    live.push(id);
    if (!attempt || attempt.response) review = true;
  }
  result.keys = keys;
  const apply = (ids: string[]) => {
    if (!tx) return;
    for (const ref of seals) tx.update(ref, { response: { error: "El intento anterior caducó sin crear el pedido. Puedes iniciar uno nuevo." },
      status: 409, leaseUntil: 0, couponCode: null, promotionClaimKeys: [], updatedAt: Date.now() });
    for (const marker of markers) tx.set(marker.ref, { couponCode: coupon.code, consumedCount: consumed, pendingOrderIds: ids, updatedAt: Date.now() }, { merge: true });
  };
  result.applyReleases = tx && (seals.length || pending.length !== live.length) ? () => apply(live) : noop;
  result.reserve = tx && orderId ? () => apply([...new Set([...live, orderId])]) : noop;
  // An agreed pending quote keeps its reservation when an admin edits the offer.
  if (orderId && live.includes(orderId)) return result;
  if (consumed + live.length >= coupon.perCustomerLimit) return { ...result,
    reason: live.length ? "Esta promoción está reservada en tus pedidos pendientes. Paga o cancela alguno antes de usarla otra vez."
      : "Ya utilizaste las veces disponibles de esta promoción.",
    ...(live.length === 1 && history.has(live[0]) && history.get(live[0])?.userId === account.uid ? { pendingOrderId: live[0] } : {}) };
  if (review) return { ...result, reason: "Una reserva de esta promoción necesita revisión. Contacta al obrador para recuperarla." };
  return result;
}

function savedKeys(order: PromotionOrder): string[] {
  return Array.isArray(order.promotionClaimKeys) ? order.promotionClaimKeys.filter((k): k is string => typeof k === "string" && /^[a-f0-9]{64}$/.test(k)) : [];
}

/** Prepared before stock/order writes; a released or stolen attempt cannot publish another discounted order. */
export async function preparePromotionConfirmation(tx: Tx, order: PromotionOrder): Promise<() => void> {
  const keys = savedKeys(order);
  if (!keys.length) return noop;
  const expected = order.couponCode ? claimKeys(order.couponCode, order) : [];
  if (keys.length !== expected.length || new Set(keys).size !== keys.length || keys.some(k => !expected.includes(k))) throw new PromotionReservationError("No pudimos confirmar la reserva de esta promoción.");
  for (const key of keys) {
    const marker = (await tx.get(counter(key))).data();
    if (!marker || marker.couponCode !== order.couponCode || !marker.pendingOrderIds?.includes(order.id)) throw new PromotionReservationError("La reserva de esta promoción cambió. Reintenta el mismo pedido.");
  }
  return noop;
}

/** Called by every confirmed-payment path. A replay or second receipt never consumes another use. */
export async function preparePromotionPayment(tx: Tx, order: PromotionOrder): Promise<() => void> {
  const snapshots: FirebaseFirestore.DocumentSnapshot[] = [];
  for (const key of savedKeys(order)) snapshots.push(await tx.get(counter(key)));
  return () => {
    for (const snap of snapshots) {
      const data = snap.data();
      if (data && data.couponCode === order.couponCode && data.pendingOrderIds?.includes(order.id)) tx.update(snap.ref, {
        pendingOrderIds: data.pendingOrderIds.filter((id: string) => id !== order.id),
        consumedCount: Math.max(0, Number(data.consumedCount) || 0) + 1, updatedAt: Date.now(),
      });
    }
  };
}

/** Cancelled/failed unpaid orders release customer quota; paid/refunded benefits remain consumed. */
export async function preparePromotionRelease(tx: Tx, order: PromotionOrder): Promise<() => void> {
  if (hadConfirmedPayment(order)) return noop;
  const snapshots: FirebaseFirestore.DocumentSnapshot[] = [];
  for (const key of savedKeys(order)) snapshots.push(await tx.get(counter(key)));
  return () => {
    for (const snap of snapshots) {
      const data = snap.data();
      if (data && data.couponCode === order.couponCode && data.pendingOrderIds?.includes(order.id)) tx.update(snap.ref, {
        pendingOrderIds: data.pendingOrderIds.filter((id: string) => id !== order.id), updatedAt: Date.now(),
      });
    }
  };
}
