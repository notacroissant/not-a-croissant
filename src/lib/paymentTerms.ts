import type { Order } from "./types";
import { newYorkDateTime, parseNewYorkDateTime } from "./paymentDate";

export type PaymentTerms = { from: "delivery" | "order"; days: number };
export function validTerms(value: unknown): value is PaymentTerms {
  const t = value as PaymentTerms | null;
  return !!t && (t.from === "delivery" || t.from === "order") && Number.isInteger(t.days) && t.days >= 0 && t.days <= 365;
}
export function validDueDate(value: unknown): value is string {
  return typeof value === "string" && /^20\d\d-\d\d-\d\d$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export const nyDay = (now = Date.now()) => newYorkDateTime(now).slice(0, 10);
export const showDate = (ymd: string) => ymd.split("-").reverse().join("/");
export function maturity(terms: PaymentTerms, delivery: string, ordered: string): string | null {
  const start = terms.from === "delivery" ? delivery : ordered;
  if (!validTerms(terms) || !validDueDate(start)) return null;
  // Calendar days, independent of daylight saving and the browser's time zone.
  const day = new Date(Date.parse(start) + terms.days * 86400000).toISOString().slice(0, 10);
  return validDueDate(day) ? day : null;
}
export function agreement(input: unknown, delivery: string, ordered: string) {
  if (validDueDate(input)) return { paymentDueDate: input, paymentTerms: null };
  if (!validTerms(input)) return null;
  const paymentDueDate = maturity(input, delivery, ordered);
  return paymentDueDate ? { paymentDueDate, paymentTerms: { from: input.from, days: input.days } } : null;
}
export function hasInvoice(o: Order) {
  return !!o.stripeInvoiceId && o.stripeInvoiceStatus !== "void";
}
export function movedDueDate(o: Order, date: string) {
  if (o.paymentTerms?.from !== "delivery" || !o.paymentDueDate || hasInvoice(o) || o.paymentStatus === "paid") return {};
  const next = maturity(o.paymentTerms, date, "");
  return next ? { paymentDueDate: next } : {};
}
export function invoiceDeadline(day: string) {
  const at = validDueDate(day) && parseNewYorkDateTime(day + "T23:59");
  return at ? Math.floor(at / 1000) + 59 : null;
}
export function stripeDueDate(seconds: unknown) {
  return typeof seconds === "number" && Number.isSafeInteger(seconds) && seconds > 0 && seconds < 4102444800 ? nyDay(seconds * 1000) : null;
}
export function dueDate(o: Order) {
  if (o.paymentStatus === "paid") return null;
  if (hasInvoice(o) && validDueDate(o.stripeInvoiceDueDate)) return o.stripeInvoiceDueDate;
  return validDueDate(o.paymentDueDate) ? o.paymentDueDate : null;
}
export const dueLabels = { late: "Vencido", today: "Vence hoy", next: "Por vencer", none: "Sin fecha acordada" };
export type DueBucket = keyof typeof dueLabels;
export function dueBucket(o: Order, day: string): DueBucket {
  const due = dueDate(o);
  return !due ? "none" : due < day ? "late" : due === day ? "today" : "next";
}
export function dueText(o: Order, day = nyDay()) {
  const due = dueDate(o);
  return due ? dueLabels[dueBucket(o, day)] + " · " + showDate(due) : dueLabels.none;
}

// Only a verified invoice snapshot can reduce a pending order's outstanding amount.
// A Zelle screenshot, a draft or a stale amount after an order edit is not an installment.
export function invoiceCredit(o: Order) {
  const paid = o.invoicePaidCents;
  if (!hasInvoice(o) || o.paymentStatus === "paid" || o.paymentStatus === "refunded" || o.cancelledAt ||
    !["open", "paid"].includes(o.stripeInvoiceStatus || "") || !Number.isSafeInteger(paid) || !paid || paid <= 0 || paid >= o.totalCents) return 0;
  return paid;
}
export function orderDue(o: Order) {
  if (o.cancelledAt || (o.paymentStatus !== "paid" && o.paymentStatus !== "pending")) return 0;
  const amount = o.paymentStatus === "paid" ? o.balanceDueCents : o.totalCents - invoiceCredit(o);
  return amount && Number.isSafeInteger(amount) && amount > 0 ? amount : 0;
}
export function invoiceSnapshot(invoice: { status?: string | null; currency?: string; amount_paid?: number; amount_remaining?: number; due_date?: number | null }, total: number) {
  const paid = invoice.amount_paid;
  const remaining = invoice.amount_remaining;
  const recognized = invoice.currency === "usd" && typeof paid === "number" && Number.isSafeInteger(paid) && paid > 0 && paid < total &&
    typeof remaining === "number" && Number.isSafeInteger(remaining) &&
    ((invoice.status === "open" && remaining === total - paid) || (invoice.status === "paid" && remaining === 0));
  return { stripeInvoiceDueDate: stripeDueDate(invoice.due_date), invoicePaidCents: recognized ? paid : null };
}
