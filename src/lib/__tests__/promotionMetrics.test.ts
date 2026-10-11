import { describe, expect, it } from 'vitest';
import { promotionMetrics, promotionCsv, type PromotionOrder } from '../promotionMetrics';
const order = (id: string, patch: Partial<PromotionOrder> = {}): PromotionOrder => ({ id, orderNum: `#${id}`, createdAt: 100, paymentStatus: 'pending', totalCents: 3000, couponCode: 'PARTNER10', discountCents: 300, customerEmail: 'buyer@example.test', ...patch });
const report = (...orders: PromotionOrder[]) => promotionMetrics(orders, '2026-10-01', '2026-10-11');
describe('promotion revenue', () => {
  it('separates pending, cancelled and paid orders, including paid cancellations', () => {
    const r = report(order('1'), order('2', { cancelledAt: 200 }), order('3', { paymentStatus: 'paid' }), order('4', { paymentStatus: 'paid', cancelledAt: 200 }));
    expect(r.totals).toMatchObject({ orders: 4, paidOrders: 2, pendingOrders: 1, cancelledUnpaidOrders: 1, collectedCents: 6000, netCents: 6000, discountCents: 600, customers: 1, paymentRate: 50 });
  });
  it('attributes partial and full refunds and uses actual charged amount after order edits', () => {
    const r = report(order('1', { paymentStatus: 'paid', totalCents: 2000, chargedCents: 3000, refundedCents: 1000 }), order('2', { paymentStatus: 'refunded', refundedCents: 0 }));
    expect(r.totals).toMatchObject({ paidOrders: 2, collectedCents: 6000, refundedCents: 4000, netCents: 2000, refundedOrders: 2, averageCents: 3000 });
    expect(r.orders[0].status).toBe('Reembolso parcial');
  });
  it('does not count a zero-dollar completion or an unconfirmed payment as income', () => {
    const r = report(order('1', { paymentStatus: 'paid', totalCents: 0 }), order('2'), order('3', { paymentStatus: 'paid', chargedCents: 0 }));
    expect(r.totals).toMatchObject({ paidOrders: 0, collectedCents: 0, discountCents: 0, pendingOrders: 1 });
  });
  it('deduplicates documents and buyers across codes without counting orders without a coupon', () => {
    const a = order('1', { paymentStatus: 'paid', customerEmail: 'BUYER@example.test ' });
    const r = report(a, a, order('2', { paymentStatus: 'paid', couponCode: 'IG' }), order('3', { paymentStatus: 'paid', couponCode: null }));
    expect(r.totals).toMatchObject({ orders: 2, customers: 1, netCents: 6000 });
    expect(r.codes).toHaveLength(2);
    expect(r.codes.every(c => c.customers === 1)).toBe(true);
    expect(r.orders[0]).not.toHaveProperty('customerEmail');
    expect(r.orders[0]).not.toHaveProperty('userId');
  });
  it('keeps paid evidence after an order becomes pending for a balance due', () => {
    expect(report(order('1', { totalCents: 5000, chargedCents: 3000 })).totals).toMatchObject({ paidOrders: 1, collectedCents: 3000, pendingOrders: 0 });
  });
  it('clamps refunds and rejects invalid monetary data', () => {
    expect(report(order('1', { paymentStatus: 'paid', refundedCents: 10000, discountCents: NaN })).totals).toMatchObject({ netCents: 0, refundedCents: 3000, discountCents: 0 });
  });
  it('exports real decimals while protecting spreadsheet cells', () => {
    const csv = promotionCsv([[' =HYPERLINK("bad")', 'a,b\nnext', '30.00', '"quote"']]);
    expect(csv).toContain('"\' =HYPERLINK(""bad"")"');
    expect(csv).toContain('"a,b\nnext"');
    expect(csv).toContain('"30.00"');
  });
});
