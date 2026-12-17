import { describe, it, expect } from 'vitest';
import type { Order } from '../types';
import { filterSalesSource, websitePayment, websiteSalesSummary } from '../websiteSales';
const now = Date.UTC(2026, 9, 5, 16);
const order = (patch: Partial<Order> = {}) => ({ id: 'sale', source: 'app', paymentStatus: 'paid', paymentMethod: 'card', totalCents: 6000, paidAt: now, deliveryFeeCents: 1000, ...patch }) as Order;
describe('website sales scope and money', () => {
  it('uses the receipt after edits, excluding unpaid increases and subtracting refunds only once', () => {
    const more = order({ chargedCents: 6000, totalCents: 7200, balanceDueCents: 1200 });
    const less = order({ chargedCents: 6000, totalCents: 5000, refundedCents: 1000, tipCents: 200 });
    expect(websitePayment(more)).toMatchObject({ gross: 6000, net: 6000, fee: 204 });
    expect(websitePayment(less)).toMatchObject({ gross: 6200, net: 5200, fee: 204 });
    expect(websiteSalesSummary([more, less], 0, now).net).toBe(11200);
  });
  it('separates manual, online and unclassified historical orders', () => {
    const rows = [order(), order({ source: 'manual' }), order({ source: undefined })];
    expect(filterSalesSource(rows, 'all')).toHaveLength(3);
    expect(filterSalesSource(rows, 'app')).toEqual([rows[0]]);
    expect(filterSalesSource(rows, 'manual')).toEqual([rows[1]]);
    expect(filterSalesSource(rows, 'unknown')).toEqual([rows[2]]);
  });
  it('excludes unpaid receipts, failed payments and their nominal fees', () => {
    const rows = [order({ paymentStatus: 'pending' }), order({ paymentStatus: 'failed' })];
    expect(websiteSalesSummary(rows, 0, now)).toMatchObject({ count: 0, net: 0, fees: 0 });
  });
  it('does not subtract discounts or add delivery twice', () => {
    const row = order({ discountCents: 500, tipCents: 200, refundedCents: 1000, stripeFeeCents: 180 });
    expect(websiteSalesSummary([row], 0, now)).toMatchObject({ gross: 6200, refunds: 1000, net: 5200, fees: 180, discounts: 500, delivery: 1000 });
  });
  it('retains incurred fees on cancelled and fully refunded orders', () => {
    const row = order({ paymentStatus: 'refunded', cancelledAt: now, stripeFeeCents: 204 });
    expect(websitePayment(row)).toMatchObject({ refunds: 6000, net: 0, fee: 204, estimated: false });
    expect(websitePayment(order({ cancelledAt: now, stripeFeeCents: 204 })).net).toBe(6000);
  });
  it('distinguishes estimated from actual fees including an actual zero', () => {
    expect(websitePayment(order())).toMatchObject({ fee: 204, estimated: true });
    expect(websitePayment(order({ stripeFeeCents: 0 }))).toMatchObject({ fee: 0, estimated: false });
    expect(websitePayment(order({ paymentMethod: 'zelle' }))).toMatchObject({ fee: 0, estimated: false });
  });
  it('never estimates a card fee for an externally paid invoice', () => {
    const invoice = { stripeInvoiceId: 'in_1', stripeInvoiceStatus: 'paid' };
    expect(websitePayment(order({ ...invoice, stripeInvoicePaymentSource: 'external' }))).toMatchObject({ fee: 0, estimated: false });
    expect(websitePayment(order({ ...invoice, stripeInvoicePaymentSource: 'external', stripeFeeCents: 204 }))).toMatchObject({ fee: 0, estimated: false });
    expect(websitePayment(order({ ...invoice, stripeInvoicePaymentSource: 'stripe', paymentMethod: 'zelle' }))).toMatchObject({ fee: 204, estimated: true });
    expect(websitePayment(order(invoice))).toMatchObject({ fee: 0, estimated: false });
  });
  it('labels missing historical invoice fees as unverified, including refunded orders', () => {
    const unknown = order({ paymentStatus: 'refunded', stripeInvoiceId: 'in_old', stripeInvoiceStatus: 'paid' });
    expect(websitePayment(unknown)).toMatchObject({ fee: 0, estimated: false, feeUnverified: true });
    expect(websiteSalesSummary([unknown], 0, now)).toMatchObject({ unverifiedFees: 1 });
    expect(websitePayment({ ...unknown, stripeInvoicePaymentSource: 'stripe' })).toMatchObject({ estimated: true, fee: 204, feeUnverified: false });
    expect(websitePayment({ ...unknown, stripeFeeCents: 117 })).toMatchObject({ feeUnverified: false, fee: 117 });
  });
  it('does not invent a payment date for historical or future-dated orders', () => {
    const rows = [order({ paidAt: null }), order({ paidAt: now + 1000 })];
    expect(websiteSalesSummary(rows, 30, now).net).toBe(0);
    expect(websiteSalesSummary(rows, 0, now).net).toBe(12000);
  });
});
