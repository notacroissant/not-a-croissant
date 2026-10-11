import type { Order } from './types';

export type PromotionOrder = Pick<Order, 'id' | 'orderNum' | 'createdAt' | 'paymentStatus' | 'totalCents'> & Partial<Pick<Order, 'couponCode' | 'customerEmail' | 'userId' | 'chargedCents' | 'refundedCents' | 'discountCents' | 'cancelledAt' | 'paidAt'>>;
export interface PromotionTotals {
  orders: number; paidOrders: number; pendingOrders: number; cancelledUnpaidOrders: number;
  refundedOrders: number; customers: number; collectedCents: number; refundedCents: number;
  netCents: number; discountCents: number; averageCents: number; paymentRate: number;
}
export interface PromotionDetail {
  id: string; orderNum: string; createdAt: number; code: string; status: string;
  collectedCents: number; refundedCents: number; netCents: number; discountCents: number;
}
export interface PromotionReport {
  from: string; to: string; generatedAt: number; totals: PromotionTotals;
  codes: (PromotionTotals & { code: string })[]; orders: PromotionDetail[];
}
const cents = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0;
const empty = (): PromotionTotals => ({ orders: 0, paidOrders: 0, pendingOrders: 0, cancelledUnpaidOrders: 0, refundedOrders: 0, customers: 0, collectedCents: 0, refundedCents: 0, netCents: 0, discountCents: 0, averageCents: 0, paymentRate: 0 });

/** Order-created cohort, current payment state. Never count a receipt upload as payment.
 * Refunds stay attributed to the original code. Tips are excluded; delivery/card fees included.
 * Monetary order edits can change discounts: this reports the discount currently recorded on the order.
 */
export function promotionMetrics(input: PromotionOrder[], from: string, to: string): PromotionReport {
  const totals = empty(), groups = new Map<string, PromotionTotals>(), buyers = new Map<string, Set<string>>();
  const allBuyers = new Set<string>(), orders: PromotionDetail[] = [], seen = new Set<string>();
  for (const order of input) {
    const code = typeof order.couponCode === 'string' ? order.couponCode.trim().toUpperCase() : '';
    if (!code || seen.has(order.id)) continue;
    seen.add(order.id);
    const collected = cents(order.chargedCents ?? order.totalCents);
    const paid = collected > 0 && (order.paymentStatus === 'paid' || order.paymentStatus === 'refunded' || cents(order.paidAt) > 0 || cents(order.chargedCents) > 0 || cents(order.refundedCents) > 0);
    const gross = paid ? collected : 0;
    const refund = paid ? Math.min(gross, order.paymentStatus === 'refunded' ? gross : cents(order.refundedCents)) : 0;
    const discount = paid ? cents(order.discountCents) : 0;
    const cancelled = !paid && !!order.cancelledAt;
    const zeroPaid = !paid && order.paymentStatus === 'paid' && collected === 0;
    const stat = groups.get(code) ?? empty(); groups.set(code, stat);
    const customer = order.customerEmail?.trim().toLowerCase() || order.userId || `order:${order.id}`;
    if (paid) { allBuyers.add(customer); const set = buyers.get(code) ?? new Set<string>(); set.add(customer); buyers.set(code, set); }
    for (const s of [totals, stat]) {
      s.orders++; s.paidOrders += Number(paid); s.pendingOrders += Number(!paid && !cancelled && !zeroPaid && order.paymentStatus !== 'refunded');
      s.cancelledUnpaidOrders += Number(cancelled); s.refundedOrders += Number(refund > 0);
      s.collectedCents += gross; s.refundedCents += refund; s.netCents += gross - refund; s.discountCents += discount;
    }
    orders.push({ id: order.id, orderNum: order.orderNum || order.id, createdAt: order.createdAt, code,
      status: refund === gross && refund > 0 ? 'Reembolsado' : refund > 0 ? 'Reembolso parcial' : paid ? (order.cancelledAt ? 'Pagado · cancelado' : 'Pagado') : cancelled ? 'Cancelado sin pago' : zeroPaid ? 'Sin cobro (total $0)' : order.paymentStatus === 'refunded' ? 'Revisar reembolso' : 'Pendiente de pago',
      collectedCents: gross, refundedCents: refund, netCents: gross - refund, discountCents: discount });
  }
  const finish = (s: PromotionTotals, customers: number) => ({ ...s, customers, averageCents: s.paidOrders ? Math.round(s.collectedCents / s.paidOrders) : 0, paymentRate: s.orders ? s.paidOrders / s.orders * 100 : 0 });
  return { from, to, generatedAt: Date.now(), totals: finish(totals, allBuyers.size),
    codes: [...groups].map(([code, s]) => ({ code, ...finish(s, buyers.get(code)?.size ?? 0) })).sort((a,b) => b.netCents - a.netCents || a.code.localeCompare(b.code)),
    orders: orders.sort((a,b) => b.createdAt - a.createdAt) };
}

/** Escape CSV formulas as well as quotes/newlines in campaign labels and order numbers. */
export function promotionCsv(rows: (string | number)[][]): string {
  return '\uFEFF' + rows.map(row => row.map(value => {
    const text = String(value), safe = /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
    return '"' + safe.replace(/"/g, '""') + '"';
  }).join(',')).join('\r\n');
}
