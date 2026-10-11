import 'server-only';
import { createHash } from 'node:crypto';
import { adminDb } from '@/lib/firebase/admin';

type Tx = FirebaseFirestore.Transaction;
type Data = FirebaseFirestore.DocumentData;
type Account = { uid: string; email: string };
export type WelcomeOrder = {
  id: string;
  userId?: string | null;
  customerEmail?: string | null;
  referralClaimKeys?: unknown;
  couponCode?: string | null;
  paymentStatus?: string;
  totalCents?: number;
  chargedCents?: number;
  refundedCents?: number;
  paidAt?: number | null;
};
export type FirstPaymentEvidence = {
  amountCents: number;
  paidAt?: number | null;
  source: 'stripe' | 'manual' | 'legacy';
};
const KEY = /^[a-f0-9]{64}$/;
const ORDER_ID = /^[A-Za-z0-9_-]{1,128}$/;
const COUPON = /^[A-Z0-9_-]{3,40}$/;
const noop = () => {};
const emailOf = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase() : '';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** Manual orders share a placeholder UID, not a customer identity. */
export function welcomeKeys(order: Pick<WelcomeOrder, 'userId' | 'customerEmail'>): string[] {
  const keys: string[] = [];
  if (order.userId && order.userId !== 'manual') keys.push(hash(`uid:${order.userId}`));
  const email = emailOf(order.customerEmail);
  if (email) keys.push(hash(`email:${email}`));
  return keys;
}

export function referralKeys(account: Account) {
  return welcomeKeys({ userId: account.uid, customerEmail: account.email });
}

/** Refunds do not undo payment; a known zero is not income. */
export function hadConfirmedPayment(order: Data): boolean {
  if (positive(order.chargedCents) || positive(order.refundedCents)) return true;
  if (order.chargedCents === 0) return false;
  if (order.paymentStatus === 'paid' || order.paymentStatus === 'refunded') return order.totalCents !== 0;
  return positive(order.paidAt) && positive(order.totalCents);
}

async function read(ref: FirebaseFirestore.DocumentReference, tx?: Tx | null) {
  return tx ? tx.get(ref) : ref.get();
}

function claimKeys(order: WelcomeOrder) {
  const saved = Array.isArray(order.referralClaimKeys)
    ? order.referralClaimKeys.filter((key): key is string => typeof key === 'string' && KEY.test(key)) : [];
  return [...new Set([...saved, ...welcomeKeys(order)])];
}

async function customerHistory(order: Pick<WelcomeOrder, 'userId' | 'customerEmail'>, tx?: Tx | null) {
  const identities: [string, string][] = [];
  if (order.userId && order.userId !== 'manual') identities.push(['userId', order.userId]);
  const email = emailOf(order.customerEmail);
  if (email) identities.push(['customerEmail', email]);
  const orders = new Map<string, Data>();
  for (const [field, value] of identities) {
    const query = adminDb().collection('orders').where(field, '==', value);
    const history = tx ? await tx.get(query) : await query.get();
    for (const doc of history.docs) orders.set(doc.id, { ...doc.data(), id: doc.id });
  }
  return [...orders.values()];
}

async function firstPayment(order: Pick<WelcomeOrder, 'userId' | 'customerEmail'>, tx?: Tx | null, history?: Data[]) {
  for (const key of welcomeKeys(order)) {
    const snap = await read(adminDb().doc(`customerFirstPayments/${key}`), tx);
    if (snap.exists) return snap.data()!;
  }
  // No first-result limit: an unpaid order must not hide a later paid one.
  const paid = (history ?? await customerHistory(order, tx)).find(hadConfirmedPayment);
  return paid ? { orderId: paid.id, paidAt: paid.paidAt ?? null, source: 'legacy' } : null;
}

/** Caller supplies confirmed positive money; prepare before any transaction writes. */
export async function prepareFirstPayment(tx: Tx, order: WelcomeOrder, evidence: FirstPaymentEvidence): Promise<() => void> {
  if (!Number.isSafeInteger(evidence.amountCents) || evidence.amountCents <= 0) return noop;
  const db = adminDb();
  const keys = welcomeKeys(order);
  if (!keys.length) return noop;
  const first: FirebaseFirestore.DocumentSnapshot[] = [];
  for (const key of keys) first.push(await tx.get(db.doc(`customerFirstPayments/${key}`)));
  const claims: FirebaseFirestore.DocumentSnapshot[] = [];
  for (const key of claimKeys(order)) claims.push(await tx.get(db.doc(`referralRedemptions/${key}`)));
  const recordedAt = Date.now();
  const payment = first.find(snap => snap.exists)?.data() ?? {
    version: 1, orderId: order.id, amountCents: evidence.amountCents,
    paidAt: positive(evidence.paidAt) ? evidence.paidAt : null, source: evidence.source, recordedAt,
  };
  return () => {
    for (const snap of first) if (!snap.exists) tx.create(snap.ref, payment);
    // A different, confirmed order retains its quoted discount.
    for (const snap of claims) if (snap.data()?.orderId === order.id && snap.data()?.state !== 'consumed') {
      tx.update(snap.ref, { state: 'consumed', consumedAt: recordedAt });
    }
  };
}

type ReleasePlan = {
  apply: () => void; applyClaims: () => void; couponCode: string | null;
  couponRef: FirebaseFirestore.DocumentReference | null; usedCount: number; released: boolean;
};
async function referralReleasePlan(tx: Tx | null, order: WelcomeOrder): Promise<ReleasePlan> {
  const empty: ReleasePlan = { apply: noop, applyClaims: noop, couponCode: null, couponRef: null, usedCount: 0, released: false };
  if (!ORDER_ID.test(order.id) || hadConfirmedPayment(order)) return empty;
  const db = adminDb();
  const stored = await read(db.doc(`orders/${order.id}`), tx);
  if (stored.exists && hadConfirmedPayment(stored.data()!)) return empty;
  const merged = { ...stored.data(), ...order } as WelcomeOrder;
  const keys = claimKeys(merged);
  const claims: FirebaseFirestore.DocumentSnapshot[] = [];
  for (const key of keys) claims.push(await read(db.doc(`referralRedemptions/${key}`), tx));
  for (const key of keys) {
    const paid = await read(db.doc(`customerFirstPayments/${key}`), tx);
    if (paid.data()?.orderId === order.id) return empty;
  }
  const owned = claims.filter(snap => snap.data()?.orderId === order.id);
  if (!owned.length || owned.some(snap => snap.data()?.state === 'consumed')) return empty;
  const codes = [...new Set(owned.map(snap => snap.data()?.couponCode))];
  if (codes.length !== 1 || typeof codes[0] !== 'string' || !COUPON.test(codes[0]) ||
    order.couponCode && order.couponCode !== codes[0]) return empty;
  const couponCode = codes[0];
  const coupon = await read(db.doc(`coupons/${couponCode}`), tx);
  const usedCount = Number(coupon.data()?.usedCount) || 0;
  const applyClaims = tx ? () => { for (const snap of owned) tx.delete(snap.ref); } : noop;
  return {
    couponCode, couponRef: coupon.exists ? coupon.ref : null, usedCount, applyClaims, released: true,
    apply: tx ? () => {
      applyClaims();
      if (coupon.exists) tx.update(coupon.ref, { usedCount: Math.max(0, usedCount - 1) });
    } : noop,
  };
}

/** Only this order's unconsumed claim returns quota; first-payment records never change. */
export async function prepareReferralRelease(tx: Tx, order: WelcomeOrder): Promise<() => void> {
  return (await referralReleasePlan(tx, order)).apply;
}

export class ReferralReservationError extends Error {
  constructor(message: string, public pendingOrderId?: string) { super(message); }
}

/** Final guard, committed with the order and its replay response. */
export async function prepareReferralConfirmation(tx: Tx, order: WelcomeOrder): Promise<() => void> {
  const keys = Array.isArray(order.referralClaimKeys) ? order.referralClaimKeys : [];
  if (!keys.length) return noop;
  const expected = welcomeKeys(order);
  if (keys.length !== expected.length || new Set(keys).size !== expected.length ||
    keys.some(key => typeof key !== 'string' || !expected.includes(key))) {
    throw new ReferralReservationError('No pudimos confirmar la reserva del descuento. Reintenta el mismo pedido.');
  }
  const refs: FirebaseFirestore.DocumentReference[] = [];
  for (const key of keys) {
    const snap = await tx.get(adminDb().doc(`referralRedemptions/${key}`));
    if (snap.data()?.orderId !== order.id || snap.data()?.couponCode !== order.couponCode || snap.data()?.state === 'consumed') {
      throw new ReferralReservationError('La reserva de bienvenida cambió. Revisa tu pedido pendiente.');
    }
    refs.push(snap.ref);
  }
  if (await firstPayment(order, tx)) {
    throw new ReferralReservationError('El descuento de bienvenida solo está disponible antes de tu primer pago confirmado.');
  }
  const confirmedAt = Date.now();
  return () => { for (const ref of refs) tx.update(ref, { state: 'reserved', confirmedAt }); };
}

export type ReferralCheck = {
  reason: string | null;
  keys: string[];
  pendingOrderId?: string;
  releasedCouponUses: Record<string, number>;
  applyReleases: () => void;
};
type ReferralOptions = { orderId?: string; couponCode?: string };

/** Display preflight; the coupon transaction repeats the check authoritatively. */
export async function checkReferral(referrerUid: string, account: Account | null, tx?: Tx | null, options: ReferralOptions = {}): Promise<ReferralCheck> {
  const result: ReferralCheck = { reason: null, keys: [], releasedCouponUses: {}, applyReleases: noop };
  if (!account) return { ...result, reason: 'Para usar un referido, inicia sesión con una cuenta y verifica tu correo.' };
  const db = adminDb();
  const owner = (await read(db.doc(`users/${referrerUid}`), tx)).data();
  if (referrerUid === account.uid || emailOf(owner?.email) === emailOf(account.email)) {
    return { ...result, reason: 'No puedes usar tu propio código. Compártelo con alguien más.' };
  }
  const identity = { userId: account.uid, customerEmail: emailOf(account.email) };
  const keys = referralKeys(account);
  const history = await customerHistory(identity, tx);
  const releases: ReleasePlan[] = [];
  const seen = new Set<string>();
  let pending: { orderId?: string; same: boolean; confirmed: boolean; review?: boolean } | null = null;
  let used = false;
  for (const key of keys) {
    const marker = (await read(db.doc(`referralRedemptions/${key}`), tx)).data();
    if (!marker) continue;
    if (marker.state === 'consumed') { used = true; continue; }
    const orderId = typeof marker.orderId === 'string' && ORDER_ID.test(marker.orderId) ? marker.orderId : null;
    if (!orderId) { pending ??= { same: false, confirmed: false, review: true }; continue; }
    if (seen.has(orderId)) continue;
    seen.add(orderId);
    const order = (await read(db.doc(`orders/${orderId}`), tx)).data();
    if (order && hadConfirmedPayment(order)) { used = true; continue; }
    if (order?.cancelledAt) {
      const release = await referralReleasePlan(tx ?? null, { ...order, id: orderId, referralClaimKeys: [...welcomeKeys(order), key] });
      if (release.released) { releases.push(release); continue; }
      pending ??= { same: false, confirmed: false, review: true };
      continue;
    }
    if (order) {
      pending = { orderId: order.userId === account.uid ? orderId : undefined,
        same: options.orderId === orderId && options.couponCode === marker.couponCode, confirmed: true };
      continue;
    }
    // Expiry alone cannot release a crashed worker's claim. Seal that exact
    // request in the same transaction so a delayed worker can no longer commit.
    const requestKey = /^checkout_([a-f0-9]{64})$/.exec(orderId)?.[1];
    const requestRef = requestKey ? db.doc(`orderRequests/${requestKey}`) : null;
    const attempt = requestRef ? (await read(requestRef, tx)).data() : null;
    const expired = attempt && !attempt.response && attempt.orderId === orderId &&
      attempt.couponCode === marker.couponCode && typeof attempt.leaseUntil === 'number' &&
      Number.isFinite(attempt.leaseUntil) && attempt.leaseUntil <= Date.now() && options.orderId !== orderId;
    if (attempt?.response && Number(attempt.status) >= 400 || expired) {
      const release = await referralReleasePlan(tx ?? null, { id: orderId, referralClaimKeys: keys, couponCode: marker.couponCode });
      if (release.released) {
        releases.push(expired && tx && requestRef ? { ...release, applyClaims: () => {
          release.applyClaims();
          tx.update(requestRef, { response: { error: 'El intento anterior caducó sin crear el pedido. Puedes iniciar uno nuevo.' }, status: 409,
            leaseUntil: 0, couponCode: null, referralClaimKeys: [], updatedAt: Date.now() });
        } } : release);
        continue;
      }
    }
    pending = { same: options.orderId === orderId && options.couponCode === marker.couponCode,
      confirmed: false, review: !attempt || !!attempt.response };
  }
  // A legacy/blind rollback may have removed markers after confirming an order.
  // The saved quote still owns the one reservation until paid or cancelled.
  for (const order of history) {
    if (seen.has(order.id) || order.cancelledAt || hadConfirmedPayment(order) || !order.couponCode) continue;
    let referred = !!order.referrerUid || Array.isArray(order.referralClaimKeys) && order.referralClaimKeys.length > 0;
    if (!referred && typeof order.couponCode === 'string' && COUPON.test(order.couponCode)) {
      const coupon = await read(db.doc(`coupons/${order.couponCode}`), tx);
      referred = !!coupon.data()?.referrerUid;
    }
    if (referred) pending = { orderId: order.userId === account.uid ? order.id : undefined,
      same: options.orderId === order.id && options.couponCode === order.couponCode, confirmed: true };
  }
  for (const release of releases) if (release.couponCode) result.releasedCouponUses[release.couponCode] = (result.releasedCouponUses[release.couponCode] ?? 0) + 1;
  result.applyReleases = tx ? () => {
    for (const release of releases) release.applyClaims();
    for (const [code, count] of Object.entries(result.releasedCouponUses)) {
      const release = releases.find(item => item.couponCode === code)!;
      if (release.couponRef) tx.update(release.couponRef, { usedCount: Math.max(0, release.usedCount - count) });
    }
  } : noop;
  const payment = await firstPayment(identity, tx, history);
  if (pending?.confirmed && pending.same) return { ...result, keys };
  if (pending?.confirmed && !used) return { ...result,
    reason: pending.orderId ? 'Tu descuento de bienvenida está reservado en un pedido pendiente. Retoma ese pedido para utilizarlo.'
      : 'Tu descuento de bienvenida está reservado en un pedido anterior. Accede a la cuenta de ese pedido o contacta al obrador para retomarlo.',
    ...(pending.orderId ? { pendingOrderId: pending.orderId } : {}) };
  if (used || payment) return { ...result, reason: 'El descuento de bienvenida solo está disponible antes de tu primer pago confirmado.' };
  if (pending && !pending.same) return { ...result, reason: pending.review
    ? 'La reserva de tu descuento necesita revisión. Contacta al obrador para recuperarla.'
    : 'Tu descuento de bienvenida está reservado en un pedido que se está preparando. Reintenta ese mismo pedido en unos segundos.' };
  return { ...result, keys };
}
