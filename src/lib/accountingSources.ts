import type Stripe from "stripe";
import { expenseCategory, signedLine, validLedgerDate, type LedgerConfig, type LedgerEntry, type LedgerIssue } from "./accounting";
import { newYorkDateTime, paymentDate } from "./paymentDate";
import type { Expense, Order } from "./types";

export type SourceEntry = Omit<LedgerEntry, "id" | "createdAt" | "createdBy">;
export interface Projection { key: string; entry: SourceEntry | null; issues: LedgerIssue[]; preserve?: boolean; receiptId?: string }
const cents = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= 1_000_000_000;
const issue = (key: string, message: string, orderId?: string): LedgerIssue => ({ id: key, sourceKey: key, message, blocking: true, ...(orderId ? { orderId } : {}) });
// Manual orders retain their original payment method after an invoice settles.
// A paid invoice can also have been settled outside Stripe.
export function processorReceipt(o: Order) {
  if (o.stripeInvoiceId && o.stripeInvoiceStatus !== "void") {
    if (o.stripeInvoicePaymentSource === "external") return null;
    if (o.stripeInvoicePaymentSource === "stripe") return o.stripeInvoicePaymentIntentId || null;
  }
  return o.stripePaymentIntentId || null;
}
export function onlineOrder(o: Order) {
  if (o.stripeInvoiceId && o.stripeInvoiceStatus !== "void") {
    if (o.stripeInvoicePaymentSource === "external") return false;
    if (o.stripeInvoicePaymentSource === "stripe") return true;
  }
  return ["card", "apple", "google"].includes(o.paymentMethod);
}

function unknownInvoice(o: Order) {
  return !!o.stripeInvoiceId && o.stripeInvoiceStatus !== "void" &&
    o.stripeInvoicePaymentSource !== "stripe" && o.stripeInvoicePaymentSource !== "external" && !onlineOrder(o);
}

/** Payment state is not a receipt. Only actual, dated receipts enter the books. */
export function projectOrder(o: Order, config: LedgerConfig): Projection {
  const key = `order:${o.id}`, result: Projection = { key, entry: null, issues: [] };
  if (!["paid", "refunded"].includes(o.paymentStatus)) return result;
  if (unknownInvoice(o)) return { ...result, preserve: true, issues: [issue(key, `Pedido ${o.orderNum}: comprueba si la factura fue cobrada por Stripe o por otro medio.`, o.id)] };
  if (onlineOrder(o)) {
    if (!o.stripePaymentIntentId && !o.stripeInvoiceId) result.issues.push(issue(key, `Pedido ${o.orderNum}: figura pagado con tarjeta pero no tiene referencia de Stripe. Comprueba el cobro y corrige el método o registra su ingreso con el comprobante.`, o.id));
    return result;
  }
  const paidAt = paymentDate(o);
  if (!paidAt) return { ...result, preserve: true, issues: [issue(key, `Pedido ${o.orderNum}: falta la fecha real del cobro. Corrígela en el pedido para incluirlo.`, o.id)] };
  const date = newYorkDateTime(paidAt).slice(0, 10);
  if (date < config.startDate) return result;
  const base = o.chargedCents ?? o.totalCents, tip = o.tipCents ?? 0;
  if (!cents(base) || !cents(tip) || base + tip <= 0 || base + tip > 1_000_000_000) return { ...result, preserve: true, issues: [issue(key, `Pedido ${o.orderNum}: revisa el importe cobrado.`, o.id)] };
  const account = o.paymentMethod === "cash" ? config.cashAccount : o.paymentMethod === "zelle" ? config.bankAccount : "unassigned";
  if (account === "unassigned") result.issues.push(issue(key, `Pedido ${o.orderNum}: indica en qué cuenta recibiste el pago con un asiento de reclasificación.`, o.id));
  result.entry = { sourceKey: key, origin: "order", date, description: `Cobro pedido ${o.orderNum}`, reference: o.orderNum, contact: o.customerName || "", kind: "income", lines: [signedLine(account, base + tip), ...(base ? [signedLine("sales", -base)] : []), ...(tip ? [signedLine("tips", -tip)] : [])] };
  return result;
}

export function projectExpense(e: Expense & { paymentAccountId?: string }, config: LedgerConfig): Projection {
  const key = `expense:${e.id}`, result: Projection = { key, entry: null, issues: [] };
  if (!validLedgerDate(e.date) || !cents(e.amountCents) || e.amountCents <= 0) return { ...result, preserve: true, issues: [issue(key, `Gasto ${e.id}: faltan una fecha o un importe válidos.`)] };
  if (e.date < config.startDate) return result;
  result.entry = { sourceKey: key, origin: "expense", date: e.date, description: e.note || e.category || "Gasto", kind: "expense", receiptUrl: e.receiptUrl || null, lines: [signedLine(expenseCategory(e), e.amountCents), signedLine(e.paymentAccountId || "unassigned", -e.amountCents)] };
  if (!e.paymentAccountId) result.issues.push(issue(key, `Gasto «${e.note || e.category}»: falta indicar la cuenta desde la que se pagó.`));
  return result;
}

/** The bank processor's immutable balance transactions are the source for cards,
 * including invoices, refunds and payouts. Online orders are NEVER also posted. */
export function projectStripe(bt: Stripe.BalanceTransaction, config: LedgerConfig, order?: Order): Projection {
  const key = `stripe:${bt.id}`, result: Projection = { key, entry: null, issues: [] };
  if (bt.currency !== "usd" || ![bt.amount, bt.fee, bt.net].every(n => Number.isSafeInteger(n) && Math.abs(n) <= 1_000_000_000) || bt.net + bt.fee !== bt.amount) return { ...result, preserve: true, issues: [issue(key, `Stripe ${bt.id}: moneda o importes no compatibles con el libro en USD.`)] };
  const date = newYorkDateTime(bt.created * 1000).slice(0, 10);
  if (date < config.startDate || (!bt.amount && !bt.fee && !bt.net)) return result;
  const category = bt.reporting_category;
  const source = bt.source, pi = source && typeof source === "object" && "payment_intent" in source ? source.payment_intent : null;
  if (category === "charge" && typeof pi === "string" && bt.amount > 0) result.receiptId = pi;
  const counter = category === "charge" ? "sales" : ["refund", "partial_capture_reversal"].includes(category) ? "returns" : ["payout", "payout_reversal"].includes(category) ? config.bankAccount : ["fee", "network_cost"].includes(category) ? "fees" : "unassigned";
  const lines = [signedLine(config.stripeAccount, bt.net), signedLine("fees", bt.fee)];
  const tip = category === "charge" && order && (order.chargedCents ?? order.totalCents) + (order.tipCents || 0) === bt.amount ? (order.tipCents || 0) : 0;
  lines.push(signedLine(counter, -(bt.amount - tip))); if (tip) lines.push(signedLine("tips", -tip));
  result.entry = { sourceKey: key, origin: "stripe", date, description: bt.description || (category === "payout" ? "Liquidación de Stripe al banco" : `Stripe · ${category}`), reference: bt.id, contact: order?.customerName || "", kind: counter === "sales" ? "income" : counter === "returns" ? "refund" : counter === "fees" ? "expense" : "transfer", lines: lines.filter(l => l.debit || l.credit) };
  if (counter === "unassigned") result.issues.push(issue(key, `Stripe ${bt.id} (${category}): clasifica la contrapartida del movimiento.`));
  return result;
}

export function projectRefund(id: string, record: { createdAt?: number; meta?: { orderId?: string; amountCents?: number } }, order: Order, config: LedgerConfig): Projection {
  const key = `refund:${id}`, result: Projection = { key, entry: null, issues: [] };
  if (unknownInvoice(order)) return { ...result, preserve: true, issues: [issue(key, `Devolución de ${order.orderNum}: verifica el medio de cobro de la factura.`, order.id)] };
  if (onlineOrder(order)) return result;
  const amount = record.meta?.amountCents;
  if (!cents(amount) || !amount || !record.createdAt || !Number.isSafeInteger(record.createdAt)) return { ...result, preserve: true, issues: [issue(key, `Devolución de ${order.orderNum}: faltan fecha o importe verificables.`, order.id)] };
  const date = newYorkDateTime(record.createdAt).slice(0, 10); if (date < config.startDate) return result;
  const account = order.paymentMethod === "cash" ? config.cashAccount : order.paymentMethod === "zelle" ? config.bankAccount : "unassigned";
  result.entry = { sourceKey: key, origin: "order", date, description: `Devolución pedido ${order.orderNum}`, reference: order.orderNum, kind: "refund", lines: [signedLine("returns", amount), signedLine(account, -amount)] };
  return result;
}
