import type { Order, Coupon } from "./types";
import { couponDate, couponDateBoundary, normalizeCode } from "./coupon";

export interface PromotionOrder {
  id: string; orderNum: string; code: string; createdAt: number | null;
  paidAt: number | null; identity: string | null; fulfillment: string;
  state: "paid" | "pending" | "failed" | "cancelled" | "refunded";
  hasPayment: boolean; grossCents: number; refundCents: number; netCents: number;
  discountCents: number; tipCents: number; balanceDueCents: number; review: boolean;
}
export interface PromotionPage { orders: PromotionOrder[]; nextCursor: string | null; scanned: number; excluded: number; asOf: number }
export interface PromotionTotals {
  orders: number; paid: number; pending: number; failed: number; cancelled: number; refunded: number;
  grossCents: number; refundCents: number; netCents: number; paidDiscountCents: number;
  reservedDiscountCents: number; tipCents: number; balanceDueCents: number; review: number;
  uniquePaid: number; unidentifiedPaid: number; averageCents: number; paidRate: number;
}
const money = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const positiveTime = (n: unknown): n is number => money(n) && n > 0 && n <= 8640000000000000;
const cents = (n: unknown) => money(n) ? n : 0;

/** A receipt image/amount is NEVER proof of payment. Keep the saved charge after edits. */
export function promotionOrder(o: Order, identity: string | null): PromotionOrder {
  const total = cents(o.totalCents), chargeKnown = money(o.chargedCents);
  const settled = o.paymentStatus === "paid" || o.paymentStatus === "refunded";
  const hasPayment = chargeKnown ? o.chargedCents! > 0 : settled && total > 0
    || cents(o.refundedCents) > 0 || positiveTime(o.paidAt) && total > 0;
  const base = hasPayment ? chargeKnown ? o.chargedCents! : total : 0;
  // Tips are separate from both totalCents and chargedCents in the saved order.
  const tip = hasPayment ? cents(o.tipCents) : 0;
  const gross = base + tip;
  // A legacy refunded state without an amount refers to the order charge, not an
  // unrecorded refund of its separate tip. Explicit amounts, including zero, win.
  const requestedRefund = money(o.refundedCents) ? o.refundedCents : o.paymentStatus === "refunded" ? base : 0;
  const refund = Math.min(gross, requestedRefund);
  const state = o.paymentStatus === "refunded" ? "refunded" : o.cancelledAt ? "cancelled"
    : o.paymentStatus === "paid" ? "paid" : o.paymentStatus === "failed" ? "failed" : "pending";
  return {
    id: o.id, orderNum: o.orderNum || o.id, code: normalizeCode(o.couponCode),
    createdAt: positiveTime(o.createdAt) ? o.createdAt : null,
    paidAt: positiveTime(o.paidAt) ? o.paidAt : null, identity, fulfillment: o.fulfillment || "unknown", state,
    hasPayment, grossCents: gross, refundCents: refund, netCents: gross - refund,
    discountCents: cents(o.discountCents), tipCents: tip, balanceDueCents: cents(o.balanceDueCents),
    review: !money(o.totalCents) || (o.chargedCents != null && !chargeKnown) || requestedRefund > gross
      || !!o.stripeInvoiceSyncReview || (chargeKnown && o.chargedCents === 0 && cents(o.refundedCents) > 0),
  };
}
export function promotionSummary(orders: PromotionOrder[]): PromotionTotals {
  const identities = new Set<string>();
  const t: PromotionTotals = { orders: 0, paid: 0, pending: 0, failed: 0, cancelled: 0, refunded: 0,
    grossCents: 0, refundCents: 0, netCents: 0, paidDiscountCents: 0, reservedDiscountCents: 0,
    tipCents: 0, balanceDueCents: 0, review: 0, uniquePaid: 0, unidentifiedPaid: 0, averageCents: 0, paidRate: 0 };
  for (const o of orders) {
    t.orders++; t.review += Number(o.review);
    if (o.hasPayment) {
      t.paid++;
      if (o.identity) identities.add(o.identity); else t.unidentifiedPaid++;
      t.paidDiscountCents += o.discountCents;
    }
    if (o.state === "pending") t.pending++;
    if (o.state === "failed") t.failed++;
    if (o.state === "cancelled") t.cancelled++;
    if (o.state === "refunded" || o.refundCents > 0) t.refunded++;
    if (!o.hasPayment && ["pending", "failed"].includes(o.state)) t.reservedDiscountCents += o.discountCents;
    t.grossCents += o.grossCents; t.refundCents += o.refundCents; t.netCents += o.netCents;
    t.tipCents += o.tipCents;
    if (!["cancelled", "refunded"].includes(o.state)) t.balanceDueCents += o.balanceDueCents;
  }
  t.uniquePaid = identities.size;
  t.averageCents = t.paid ? Math.round(t.netCents / t.paid) : 0;
  t.paidRate = t.orders ? 100 * t.paid / t.orders : 0;
  return t;
}
/** Cohort by creation date in New York; a refund remains with its original order. */
export function filterPromotionOrders(rows: PromotionOrder[], from: string, to: string, code = ""): PromotionOrder[] {
  const start = from ? couponDateBoundary(from) : null, end = to ? couponDateBoundary(to, true) : null;
  if ((start != null && !Number.isFinite(start)) || (end != null && !Number.isFinite(end)) || (start != null && end != null && start > end)) return [];
  return rows.filter(o => (!code || o.code === code) && (!from && !to || o.createdAt !== null
    && (start === null || o.createdAt >= start) && (end === null || o.createdAt <= end)));
}
export const PROMO_STATES: Record<PromotionOrder["state"], string> = { paid: "Pagado", pending: "Pendiente", failed: "Pago fallido", cancelled: "Cancelado", refunded: "Reembolsado" };
export function promotionTimeline(rows: PromotionOrder[]) {
  const groups = new Map<string, PromotionOrder[]>();
  for (const o of rows) { const day = o.createdAt ? couponDate(o.createdAt).slice(0, 7) : "Sin fecha"; groups.set(day, [...(groups.get(day) || []), o]); }
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([month, orders]) => ({ month, ...promotionSummary(orders) }));
}
/** Spreadsheet programs must not execute user-controlled codes/order numbers. */
export function csvCell(value: unknown): string {
  let s = String(value ?? "");
  if (/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
export function promotionCsv(rows: PromotionOrder[], coupons: Coupon[], detailed = false): string {
  const lines: unknown[][] = [];
  if (detailed) {
    lines.push(["Pedido", "Código", "Campaña actual del código", "Fecha creación (NY)", "Estado", "Cobro confirmado", "Cobrado USD", "Reembolsado USD", "Neto cobrado USD", "Descuento guardado USD", "Propina USD", "Revisar"]);
    for (const o of rows) lines.push([o.orderNum, o.code, coupons.find(c => c.code === o.code)?.partner || "", o.createdAt ? couponDate(o.createdAt) : "", PROMO_STATES[o.state], o.hasPayment ? "Sí" : "No", o.grossCents / 100, o.refundCents / 100, o.netCents / 100, o.discountCents / 100, o.tipCents / 100, o.review ? "Sí" : "No"]);
  } else {
    lines.push(["Código", "Campaña actual del código", "Pedidos", "Con cobro", "Pendientes", "Fallidos", "Cancelados", "Con reembolso", "Cobrado USD", "Reembolsado USD", "Neto cobrado USD", "Descuento en pedidos con cobro USD", "Descuento reservado USD", "Compradores identificados", "Ticket neto USD", "Tasa de pedidos con cobro %"]);
    for (const code of [...new Set(rows.map(o => o.code))].sort()) {
      const t = promotionSummary(rows.filter(o => o.code === code));
      lines.push([code, coupons.find(c => c.code === code)?.partner || "", t.orders, t.paid, t.pending, t.failed, t.cancelled, t.refunded, t.grossCents / 100, t.refundCents / 100, t.netCents / 100, t.paidDiscountCents / 100, t.reservedDiscountCents / 100, t.uniquePaid, t.averageCents / 100, t.paidRate.toFixed(2)]);
    }
  }
  return "\uFEFF" + lines.map(line => line.map(csvCell).join(",")).join("\r\n");
}
