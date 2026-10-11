import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ docs: new Map<string, Record<string, unknown>>(), orders: [] as Record<string, unknown>[] }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: () => ({
  doc: (path: string) => ({ path, get: async () => ({ exists: state.docs.has(path), data: () => state.docs.get(path) }) }),
  collection: () => ({ where: (field: string, _op: string, value: string) => ({ get: async () => ({
    docs: state.orders.filter(o => o[field] === value).map((o, i) => ({ id: String(o.id ?? i), data: () => o })),
  }) }) }),
}) }));
import { checkReferral, referralKeys, welcomeKeys, hadConfirmedPayment, prepareFirstPayment } from '../referralServer';
const account = { uid: 'new', email: 'new@example.test' };
beforeEach(() => { state.docs.clear(); state.orders = []; });
describe('welcome eligibility follows confirmed payment', () => {
  it('requires the verified account supplied by authentication', async () => {
    expect((await checkReferral('owner', null)).reason).toContain('verifica');
  });
  it('rejects self use by UID or normalized email', async () => {
    expect((await checkReferral('new', account)).reason).toContain('propio');
    state.docs.set('users/owner', { email: ' NEW@EXAMPLE.TEST ' });
    expect((await checkReferral('owner', account)).reason).toContain('propio');
  });
  it.each(['pending', 'failed'])('does not consume welcome for %s orders, including unpaid cancellations', async paymentStatus => {
    state.orders = [{ userId: account.uid, paymentStatus, totalCents: 3000 }, { customerEmail: account.email, paymentStatus, totalCents: 3000, cancelledAt: 10 }];
    expect((await checkReferral('owner', account)).reason).toBeNull();
  });
  it.each(['paid', 'refunded'])('recognizes legacy %s even without a referral code or new payment marker', async paymentStatus => {
    state.orders = [{ userId: account.uid, paymentStatus: 'pending' }, { customerEmail: account.email, paymentStatus, totalCents: 3000, cancelledAt: 10 }];
    expect((await checkReferral('owner', account)).reason).toContain('primer pago');
  });
  it('retains permanent first-payment evidence by UID or email after status corrections', async () => {
    for (const key of referralKeys(account)) {
      state.docs.clear(); state.docs.set(`customerFirstPayments/${key}`, { orderId: 'past-payment' });
      expect((await checkReferral('owner', account)).reason).toContain('primer pago');
    }
  });
  it('explains an ambiguous legacy marker as needing review instead of claiming payment', async () => {
    state.docs.set(`referralRedemptions/${referralKeys(account)[0]}`, { couponCode: 'OTHER' });
    const result = await checkReferral('owner', account);
    expect(result.reason).toContain('revisión');
    expect(result.pendingOrderId).toBeUndefined();
  });
  it('finds a legacy unpaid referral order even if its reservation markers disappeared', async () => {
    state.orders = [{ id: 'pending-order', userId: account.uid, paymentStatus: 'pending', couponCode: 'OLD-CODE' }];
    state.docs.set('coupons/OLD-CODE', { referrerUid: 'owner' });
    const result = await checkReferral('owner', account);
    expect(result.reason).toContain('reservado');
    expect(result.pendingOrderId).toBe('pending-order');
  });
  it('does not expose a previous account order ID through the shared email identity', async () => {
    state.orders = [{ id: 'private-old-order', userId: 'previous', customerEmail: account.email, paymentStatus: 'pending', couponCode: 'OLD-CODE', referrerUid: 'owner' }];
    const result = await checkReferral('owner', account);
    expect(result.reason).toContain('cuenta de ese pedido');
    expect(result.pendingOrderId).toBeUndefined();
  });
  it('keeps identity keys private and never uses the shared manual UID', () => {
    expect(referralKeys({ uid: 'different', email: ' NEW@EXAMPLE.TEST ' })[1]).toBe(referralKeys(account)[1]);
    expect(referralKeys(account).every(k => /^[a-f0-9]{64}$/.test(k))).toBe(true);
    expect(welcomeKeys({ userId: 'manual', customerEmail: account.email })).toEqual([referralKeys(account)[1]]);
    expect(welcomeKeys({ userId: 'manual', customerEmail: '' })).toEqual([]);
  });
  it('recognizes partial real money but excludes a known zero-value paid order', () => {
    expect(hadConfirmedPayment({ paymentStatus: 'pending', chargedCents: 100, totalCents: 3000 })).toBe(true);
    expect(hadConfirmedPayment({ paymentStatus: 'pending', refundedCents: 100, totalCents: 3000 })).toBe(true);
    expect(hadConfirmedPayment({ paymentStatus: 'paid', totalCents: 0 })).toBe(false);
    expect(hadConfirmedPayment({ paymentStatus: 'paid', chargedCents: 0, totalCents: 3000 })).toBe(false);
  });
  it.each([0, -1, NaN, Infinity, 0.5])('does not prepare consumption without positive integer money (%s)', async amountCents => {
    const tx = { get: vi.fn(), create: vi.fn() };
    const apply = await prepareFirstPayment(tx as never, { id: 'order', userId: 'new' }, { amountCents, source: 'stripe' });
    apply();
    expect(tx.get).not.toHaveBeenCalled();
    expect(tx.create).not.toHaveBeenCalled();
  });
});
