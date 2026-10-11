import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emulatorDb } from './emulatorDb';
const auth = vi.hoisted(() => ({ allowed: true }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/firebase/admin', () => ({ adminDb: () => emulatorDb('promo-metrics'), verifyAdmin: async () => auth.allowed ? { uid: 'admin' } : null }));
import { GET } from '@/app/api/admin/coupons/metrics/route';
import { couponDateBoundary } from '../coupon';
const read = (query = 'from=2026-10-01&to=2026-10-11') => GET(new Request(`https://example.test/api/admin/coupons/metrics?${query}`));
beforeEach(() => { auth.allowed = true; });
it('does not expose metrics to non-admins', async () => { auth.allowed = false; expect((await read()).status).toBe(403); });
it.each(['', 'from=bad&to=2026-10-11', 'from=2026-10-12&to=2026-10-11', 'from=2020-01-01&to=2026-10-11'])('rejects invalid or excessive date ranges: %s', async query => { expect((await read(query)).status).toBe(400); });
describe.skipIf(!process.env.FIRESTORE_EMULATOR_HOST)('metrics Firestore query', () => {
  it('paginates more than 500 tied timestamps and observes NY date boundaries', async () => {
    const db = emulatorDb('promo-metrics');
    const old = await db.collection('orders').get();
    for (let i = 0; i < old.docs.length; i += 400) { const b = db.batch(); old.docs.slice(i,i+400).forEach(d => b.delete(d.ref)); await b.commit(); }
    const start = couponDateBoundary('2026-10-01')!, end = couponDateBoundary('2026-10-11', true)!;
    for (let i = 0; i < 502; i += 400) {
      const b = db.batch();
      for (let n = i; n < Math.min(i+400,502); n++) b.set(db.doc(`orders/order-${n}`), { orderNum: `#${n}`, createdAt: start, couponCode: 'PARTNER10', totalCents: 1000, paymentStatus: 'paid', customerEmail: 'same@example.test' });
      await b.commit();
    }
    const b = db.batch();
    b.set(db.doc('orders/before'), { createdAt: start-1, couponCode: 'BEFORE', paymentStatus: 'paid', totalCents: 1000 });
    b.set(db.doc('orders/after'), { createdAt: end+1, couponCode: 'AFTER', paymentStatus: 'paid', totalCents: 1000 });
    b.set(db.doc('orders/at-end'), { createdAt: end, couponCode: 'END', paymentStatus: 'pending', totalCents: 1000 });
    await b.commit();
    const response = await read(), data = await response.json();
    expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toContain('no-store');
    expect(data.totals).toMatchObject({ orders: 503, paidOrders: 502, pendingOrders: 1, collectedCents: 502000, customers: 1 });
    expect(data.codes.map((c: { code: string }) => c.code)).toEqual(['PARTNER10','END']);
    expect(JSON.stringify(data)).not.toContain('same@example.test');
  }, 20000);
});
