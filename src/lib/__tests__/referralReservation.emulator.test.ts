import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import type { OrderRequest } from '../orderRequest';
import type { WelcomeOrder } from '../referralServer';

const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
const EMAIL = 'buyer@example.test';
const ACCOUNT = { uid: 'buyer', email: EMAIL };
const DAY = '2099-03-10';
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/admin', () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Requires Firestore emulator');
    const app = getApps().find(app => app.name === 'referral-reservations')
      ?? initializeApp({ projectId: 'demo-nac-referral-reservations' }, 'referral-reservations');
    return getFirestore(app);
  },
  adminAuth: () => ({ getUser: async () => ({ email: 'buyer@example.test', emailVerified: true, providerData: [{ providerId: 'password' }] }) }),
  verifyBearer: async (header: string | null) => header?.startsWith('Bearer ')
    ? { uid: header.slice(7), email: 'buyer@example.test', email_verified: true, guest: false } : null,
}));
vi.mock('@/lib/botProtection', () => ({ checkShopper: async () => null }));
vi.mock('@/lib/direccionServer', () => ({ comprobarDireccion: async () => ({ precision: "exacta", state: "NY", county: "New York County", line1: "", city: "", zip: "", lat: 40.79, lng: -73.94 }), textoDeDireccion: () => 'test-address' }));
vi.mock('@/lib/stripe', () => ({ stripe: { paymentIntents: { create: vi.fn(), cancel: vi.fn() } } }));
vi.mock('@/lib/email', () => ({ sendEmail: vi.fn(async () => true), newOrderAdminEmail: () => ({ subject: '', body: '' }) }));
vi.mock('@/lib/orderRecoveryEmail', () => ({ ensureOrderRecoveryEmail: vi.fn(async () => true) }));
vi.mock('@/lib/correosServer', () => ({ destinatariosDeAvisos: async () => [] }));
vi.mock('@/lib/push', () => ({ sendAdminPush: vi.fn(async () => {}) }));
vi.mock('@/lib/gcal', () => ({ sincronizarEntregaEnSegundoPlano: vi.fn() }));
vi.mock('@/lib/notifyError', () => ({ notifyError: vi.fn(async () => {}) }));
vi.mock('@/lib/rateLimit', () => ({
  rateLimit: async () => ({ ok: true, retryAfterSec: 60 }), clientIp: () => '127.0.0.1', tooManyRequests: () => new Response('Limited', { status: 429 }),
}));

let db: FirebaseFirestore.Firestore;
let POST: (req: Request) => Promise<Response>;
let GET: (req: Request) => Promise<Response>;
let referral: typeof import('../referralServer');
let requests: typeof import('../orderRequest');
const body = (requestId: string) => ({ requestId, customerPhone: '2125550100', items: [{ productId: 'cf', qty: 1 }], fulfillment: 'pickup',
  pickupDate: DAY, paymentMethod: 'zelle', couponCode: 'WELCOME' });
const post = (requestId: string, uid = ACCOUNT.uid) => POST(new Request('http://test/api/orders', {
  method: 'POST', headers: { Authorization: `Bearer ${uid}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body(requestId)),
}));
const validate = (uid = ACCOUNT.uid) => GET(new Request('http://test/api/coupons/validate?code=WELCOME&itemsCents=3000', {
  headers: { Authorization: `Bearer ${uid}` },
}));
const useCount = async () => (await db.doc('coupons/WELCOME').get()).data()?.usedCount;
const storedOrder = async (id: string) => ({ id, ...(await db.doc(`orders/${id}`).get()).data() }) as WelcomeOrder;

beforeAll(async () => {
  if (!emulator) return;
  db = (await import('../firebase/admin')).adminDb();
  referral = await import('../referralServer');
  requests = await import('../orderRequest');
  ({ POST } = await import('@/app/api/orders/route'));
  ({ GET } = await import('@/app/api/coupons/validate/route'));
});
beforeEach(async () => {
  if (!emulator) return;
  for (const collection of ['orders', 'counters', 'products', 'coupons', 'orderNums', 'orderRequests', 'memberships', 'referralRedemptions', 'customerFirstPayments', 'users']) {
    const docs = await db.collection(collection).get();
    await Promise.all(docs.docs.map(doc => doc.ref.delete()));
  }
  await db.doc('config/store').set({ preordersOpen: true, maxDozensPerDay: 20, blockedDates: [] });
  await db.doc('products/cf').set({ active: true, stock: 10, priceCents: 3000 });
  await db.doc('coupons/WELCOME').set({ active: true, type: 'percent', value: 10, usageLimit: 10, usedCount: 0, referrerUid: 'owner' });
  await db.doc('users/owner').set({ email: 'owner@example.test' });
});

async function reserveAbandoned(requestId: string): Promise<OrderRequest> {
  const { request } = await requests.claimOrderRequest(ACCOUNT.uid, body(requestId));
  expect(request).not.toBeNull();
  const keys = referral.referralKeys(ACCOUNT);
  await request!.ref.update({ couponCode: 'WELCOME', discountCents: 300, referrerUid: 'owner', referralClaimKeys: keys, leaseUntil: Date.now() - 1 });
  for (const key of keys) await db.doc(`referralRedemptions/${key}`).set({ orderId: request!.orderId, couponCode: 'WELCOME', referrerUid: 'owner', state: 'reserved' });
  await db.doc('coupons/WELCOME').update({ usedCount: 1, usageLimit: 1 });
  return request!;
}

async function cancelUnpaid(orderId: string) {
  await db.runTransaction(async tx => {
    const snap = await tx.get(db.doc(`orders/${orderId}`));
    const release = await referral.prepareReferralRelease(tx, { ...snap.data(), id: orderId });
    release();
    tx.update(snap.ref, { cancelledAt: Date.now() });
  });
}

describe.skipIf(!emulator)('welcome reservation ownership and recovery with real Firestore transactions', () => {
  it.each(['buyer', 'same-email-other-uid'])('permits only one concurrent reservation for customer identity (%s)', async otherUid => {
    const responses = await Promise.all([post('concurrent-referral-first'), post('concurrent-referral-second', otherUid)]);
    expect(responses.filter(response => response.status === 200)).toHaveLength(1);
    expect(responses.every(response => [200, 400, 409].includes(response.status))).toBe(true);
    const orderDocs = await db.collection('orders').get();
    expect(orderDocs.size).toBe(1);
    const order = orderDocs.docs[0];
    expect(order.data()).toMatchObject({ totalCents: 2700, discountCents: 300, referrerUid: 'owner', paymentStatus: 'pending' });
    expect(await useCount()).toBe(1);
    expect((await db.collection('customerFirstPayments').get()).empty).toBe(true);
    const checks = await Promise.all([validate('buyer'), validate(otherUid)]);
    for (const [index, response] of checks.entries()) {
      const check = await response.json();
      expect(check).toMatchObject({ valid: false, reason: expect.stringContaining('reservado') });
      const uid = index === 0 ? 'buyer' : otherUid;
      if (uid === order.data().userId) expect(check.pendingOrderId).toBe(order.id);
      else expect(check).not.toHaveProperty('pendingOrderId');
    }
  });

  it('releases an unpaid cancellation once and a delayed release cannot touch its replacement', async () => {
    const original = await post('referral-cancel-original');
    expect(original.status).toBe(200);
    const { orderId } = await original.json();
    const priorOrder = await storedOrder(orderId);
    await cancelUnpaid(orderId);
    await cancelUnpaid(orderId);
    expect(await useCount()).toBe(0);
    expect((await db.collection('referralRedemptions').get()).empty).toBe(true);
    expect((await db.collection('customerFirstPayments').get()).empty).toBe(true);
    const replacement = await post('referral-after-cancellation');
    expect(replacement.status).toBe(200);
    const next = await replacement.json();
    await db.runTransaction(async tx => { const release = await referral.prepareReferralRelease(tx, priorOrder); release(); });
    expect(await useCount()).toBe(1);
    for (const key of referral.referralKeys(ACCOUNT)) expect((await db.doc(`referralRedemptions/${key}`).get()).data()?.orderId).toBe(next.orderId);
  });

  it('keeps a confirmed unpaid quote resumable without consuming or reserving a second use', async () => {
    const original = await post('referral-confirmed-quote');
    expect(original.status).toBe(200);
    const result = await original.json();
    await db.runTransaction(async tx => {
      const record = await referral.prepareFirstPayment(tx, { id: 'ordinary-paid-order', userId: ACCOUNT.uid, customerEmail: EMAIL }, { amountCents: 100, source: 'stripe' });
      record();
    });
    const replay = await post('referral-confirmed-quote');
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual(result);
    const check = await (await validate()).json();
    expect(check).toMatchObject({ valid: false, pendingOrderId: result.orderId });
    expect(await useCount()).toBe(1);
    expect((await db.collection('orders').get()).size).toBe(1);
    for (const key of referral.referralKeys(ACCOUNT)) expect((await db.doc(`referralRedemptions/${key}`).get()).data()?.state).toBe('reserved');
  });

  it('reclaims a cancelled legacy reservation lazily without changing data in display validation', async () => {
    const keys = referral.referralKeys(ACCOUNT);
    await db.doc('orders/legacy-cancelled').set({ userId: ACCOUNT.uid, customerEmail: EMAIL, couponCode: 'WELCOME', paymentStatus: 'pending', totalCents: 2700, cancelledAt: 1 });
    for (const key of keys) await db.doc(`referralRedemptions/${key}`).set({ orderId: 'legacy-cancelled', couponCode: 'WELCOME' });
    await db.doc('coupons/WELCOME').update({ usedCount: 1, usageLimit: 1 });
    expect(await (await validate()).json()).toMatchObject({ valid: true, discountCents: 300 });
    expect(await useCount()).toBe(1);
    const response = await post('referral-legacy-recovered');
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(await useCount()).toBe(1);
    for (const key of keys) expect((await db.doc(`referralRedemptions/${key}`).get()).data()?.orderId).toBe(result.orderId);
  });

  it('aggregates two cancelled legacy claims of the same coupon into one correct quota write', async () => {
    const [uidKey, emailKey] = referral.referralKeys(ACCOUNT);
    await db.doc('orders/legacy-uid-order').set({ userId: ACCOUNT.uid, customerEmail: 'older@example.test', couponCode: 'WELCOME', paymentStatus: 'pending', totalCents: 2700, cancelledAt: 1 });
    await db.doc('orders/legacy-email-order').set({ userId: 'older-uid', customerEmail: EMAIL, couponCode: 'WELCOME', paymentStatus: 'failed', totalCents: 2700, cancelledAt: 1 });
    await db.doc(`referralRedemptions/${uidKey}`).set({ orderId: 'legacy-uid-order', couponCode: 'WELCOME' });
    await db.doc(`referralRedemptions/${emailKey}`).set({ orderId: 'legacy-email-order', couponCode: 'WELCOME' });
    await db.doc('coupons/WELCOME').update({ usedCount: 2 });
    await db.runTransaction(async tx => {
      const check = await referral.checkReferral('owner', ACCOUNT, tx);
      expect(check.reason).toBeNull();
      expect(check.releasedCouponUses).toEqual({ WELCOME: 2 });
      check.applyReleases();
    });
    expect(await useCount()).toBe(0);
    expect((await db.collection('referralRedemptions').get()).empty).toBe(true);
  });

  it('seals an expired orphan before replacing its reservation so the old worker cannot commit', async () => {
    const old = await reserveAbandoned('referral-orphan-abandoned');
    expect(await (await validate()).json()).toMatchObject({ valid: true });
    expect((await old.ref.get()).data()?.response).toBeUndefined();
    const response = await post('referral-orphan-replacement');
    expect(response.status).toBe(200);
    const result = await response.json();
    expect((await old.ref.get()).data()).toMatchObject({ status: 409, leaseUntil: 0, couponCode: null, referralClaimKeys: [], response: { error: expect.stringContaining('caducó') } });
    const { saveReservedOrder } = await import('../orderReservation');
    await expect(saveReservedOrder(db.doc(`orders/${old.orderId}`), {
      userId: ACCOUNT.uid, customerEmail: EMAIL, pickupDate: DAY, dozens: 1, items: [],
      couponCode: 'WELCOME', referralClaimKeys: referral.referralKeys(ACCOUNT),
    }, { request: old, response: { orderId: old.orderId } })).rejects.toBeInstanceOf(requests.OrderRequestConflict);
    expect((await db.doc(`orders/${old.orderId}`).get()).exists).toBe(false);
    expect((await db.collection('orders').get()).size).toBe(1);
    expect(await useCount()).toBe(1);
    // A stale request's terminal cleanup must also leave the replacement alone.
    await requests.finishOrderRequest(old, Response.json({ error: 'late failure' }, { status: 503 }));
    expect(await useCount()).toBe(1);
    for (const key of referral.referralKeys(ACCOUNT)) expect((await db.doc(`referralRedemptions/${key}`).get()).data()?.orderId).toBe(result.orderId);
  });

  it('does not reclaim an orphan whose cached success is ambiguous without an order document', async () => {
    const old = await reserveAbandoned('referral-missing-success');
    await old.ref.update({ response: { orderId: old.orderId }, status: 200, leaseUntil: 0 });
    const check = await (await validate()).json();
    expect(check).toMatchObject({ valid: false, reason: expect.stringContaining('revisión') });
    expect(check).not.toHaveProperty('pendingOrderId');
    const response = await post('referral-after-ambiguous');
    expect(response.status).toBe(400);
    expect((await db.collection('orders').get()).empty).toBe(true);
    expect(await useCount()).toBe(1);
    expect((await old.ref.get()).data()?.status).toBe(200);
  });

  it('finds a pending legacy discounted order even when its claim markers are missing', async () => {
    await db.doc('orders/legacy-no-marker').set({ userId: ACCOUNT.uid, customerEmail: EMAIL, couponCode: 'WELCOME', paymentStatus: 'pending', totalCents: 2700 });
    const check = await (await validate()).json();
    expect(check).toMatchObject({ valid: false, pendingOrderId: 'legacy-no-marker' });
    const response = await post('referral-after-missing-marker');
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ pendingOrderId: 'legacy-no-marker' });
    expect((await db.collection('orders').get()).size).toBe(1);
    expect(await useCount()).toBe(0);
  });

  it('rejects duplicate server claim keys at final confirmation before any write', async () => {
    const [uidKey] = referral.referralKeys(ACCOUNT);
    await db.doc(`referralRedemptions/${uidKey}`).set({ orderId: 'corrupt-keys', couponCode: 'WELCOME', state: 'reserved' });
    await expect(db.runTransaction(async tx => {
      const apply = await referral.prepareReferralConfirmation(tx, { id: 'corrupt-keys', userId: ACCOUNT.uid, customerEmail: EMAIL,
        couponCode: 'WELCOME', referralClaimKeys: [uidKey, uidKey] });
      apply();
    })).rejects.toBeInstanceOf(referral.ReferralReservationError);
    expect((await db.doc(`referralRedemptions/${uidKey}`).get()).data()).not.toHaveProperty('confirmedAt');
  });
});
