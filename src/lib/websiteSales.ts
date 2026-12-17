import type { Order } from './types';
import { propinaDe, reembolsadoDe } from './ingresos';
import { stripeFeeFor } from './fees';
import { inPaymentWindow } from './paymentDate';

export type SalesSource = 'all' | 'app' | 'manual' | 'unknown';
export function filterSalesSource(orders: Order[], source: SalesSource): Order[] {
  return orders.filter(o => source === 'all' || (source === 'unknown' ? !o.source : o.source === source));
}
export const hasRecordedPayment = (o: Order) => o.paymentStatus === 'paid' || o.paymentStatus === 'refunded';
const cents = (n: number | undefined | null) => Number.isFinite(n) ? Math.max(0, Math.floor(n!)) : 0;
export function websitePayment(o: Order) {
  if (!hasRecordedPayment(o)) return { gross: 0, refunds: 0, net: 0, fee: 0, estimated: false, feeUnverified: false };
  // Editing a paid order changes the price, not the original receipt.
  const charged = cents(o.chargedCents ?? o.totalCents);
  const gross = charged + propinaDe(o);
  // A fully refunded legacy order may not have a refundedCents field.
  const refunds = o.paymentStatus === 'refunded' ? gross : Math.min(gross, reembolsadoDe(o));
  const actualFee = typeof o.stripeFeeCents === 'number' && Number.isFinite(o.stripeFeeCents) && o.stripeFeeCents >= 0;
  const hasInvoice = !!o.stripeInvoiceId && o.stripeInvoiceStatus !== 'void';
  const externalInvoice = hasInvoice && o.stripeInvoicePaymentSource === 'external';
  const feeUnverified = hasInvoice && !actualFee && !externalInvoice && o.stripeInvoicePaymentSource !== 'stripe';
  const estimated = !actualFee && (hasInvoice ? o.stripeInvoicePaymentSource === 'stripe' : ['card', 'apple', 'google'].includes(o.paymentMethod));
  // Cancellation/refund does not erase a processor fee already incurred.
  const fee = externalInvoice ? 0 : actualFee ? cents(o.stripeFeeCents) : estimated ? stripeFeeFor(charged) : 0;
  return { gross, refunds, net: gross - refunds, fee, estimated, feeUnverified };
}
export function websiteSalesSummary(orders: Order[], days: number, now: number) {
  const settled = orders.filter(o => hasRecordedPayment(o) && inPaymentWindow(o, days, now));
  return settled.reduce((sum, o) => {
    const row = websitePayment(o);
    return { gross: sum.gross + row.gross, refunds: sum.refunds + row.refunds, net: sum.net + row.net,
      fees: sum.fees + row.fee, estimatedFees: sum.estimatedFees + Number(row.estimated), unverifiedFees: sum.unverifiedFees + Number(row.feeUnverified),
      discounts: sum.discounts + cents(o.discountCents), delivery: sum.delivery + cents(o.deliveryFeeCents), count: sum.count + 1 };
  }, { gross: 0, refunds: 0, net: 0, fees: 0, estimatedFees: 0, unverifiedFees: 0, discounts: 0, delivery: 0, count: 0 });
}
