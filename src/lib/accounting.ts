import type { InvoiceDraft, InvoiceRecordHistory, PurchaseInvoice } from "./purchaseInvoice";
import { newYorkDateTime, parseNewYorkDateTime } from "./paymentDate";
import type { Expense, Order } from "./types";
import { dueDate, orderDue } from "./paymentTerms";

export type AccountType = "asset" | "liability" | "equity" | "income" | "expense";
export interface LedgerAccount { id: string; code: string; name: string; type: AccountType; money: boolean; system?: boolean; archived?: boolean; openingRecorded?: boolean }
export interface LedgerLine { accountId: string; debit: number; credit: number }
export type EntryKind = "income" | "expense" | "transfer" | "contribution" | "withdrawal" | "loan" | "repayment" | "asset" | "journal" | "opening" | "refund" | "reversal";
export interface LedgerEntry extends InvoiceRecordHistory { invoice?: PurchaseInvoice; id: string; date: string; description: string; kind: EntryKind; lines: LedgerLine[]; origin: "manual" | "order" | "expense" | "stripe" | "bill" | "system"; sourceKey?: string; reference?: string; contact?: string; receiptUrl?: string | null; createdAt: number; createdBy: string; reversalOf?: string; reversedBy?: string; fingerprint?: string }
export interface LedgerIssue { reviewedAt?: number; reviewVersion?: string; id: string; message: string; sourceKey?: string; orderId?: string; blocking: boolean }
export type TrackedBalance = "bank" | "cash";
export interface BalanceReference {
  accountId: string;
  date: string;
  point: "start" | "end";
  cents: number;
  version: number;
}
export interface LedgerConfig { balanceReferences?: Partial<Record<TrackedBalance, BalanceReference>>; startDate: string; closedThrough: string | null; revision: number; lastSyncAt?: number; lastSyncError?: string | null; bankAccount: string; cashAccount: string; stripeAccount: string }
export interface Bill extends InvoiceRecordHistory { invoice?: PurchaseInvoice; id: string; direction: "payable" | "receivable"; contact: string; reference: string; description: string; date: string; dueDate: string; amountCents: number; paidCents: number; categoryId: string; cancelledAt?: number | null; receiptUrl?: string | null }
export interface StatementRow { id: string; accountId: string; date: string; description: string; amountCents: number; reference: string; status: "pending" | "matched" | "ignored"; entryId?: string | null; duplicate?: boolean }
export interface Receivable { id: string; orderNum: string; customer: string; amountCents: number; date: string | null; status: string; dueDate?: string | null }
export interface AccountingData { invoiceDrafts?: InvoiceDraft[]; config: LedgerConfig; accounts: LedgerAccount[]; entries: LedgerEntry[]; bills: Bill[]; statements: StatementRow[]; issues: LedgerIssue[]; receivables: Receivable[]; complete: boolean; receivablesComplete?: boolean; purchaseSourcesComplete?: boolean }
export const ACCOUNT_TYPES: Record<AccountType, string> = { asset: "Activo", liability: "Deuda / pasivo", equity: "Capital", income: "Ingreso", expense: "Gasto" };
export const KIND_LABEL: Record<EntryKind, string> = { income: "Ingreso", expense: "Gasto", transfer: "Transferencia", contribution: "Aporte del dueño", withdrawal: "Retiro del dueño", loan: "Préstamo recibido", repayment: "Devolución de préstamo", asset: "Compra de equipo", journal: "Asiento manual", opening: "Saldo inicial", refund: "Devolución", reversal: "Anulación" };
const account = (id: string, code: string, name: string, type: AccountType, money = false): LedgerAccount => ({ id, code, name, type, money, system: true });
export const STRIPE_HOLD = account("stripe-hold", "1030", "Stripe · fondos retenidos", "asset");
export const DEFAULT_ACCOUNTS: LedgerAccount[] = [
  account("cash", "1000", "Caja · efectivo", "asset", true), account("bank", "1010", "Banco · Zelle y depósitos", "asset", true), account("stripe", "1020", "Stripe · cobros y liquidaciones", "asset", true),
  STRIPE_HOLD, account("unassigned", "1090", "Movimientos por clasificar", "asset"), account("equipment", "1500", "Equipos y mobiliario", "asset"),
  account("credit-card", "2000", "Tarjeta del negocio", "liability", true), account("loans", "2100", "Préstamos", "liability"), account("tax-payable", "2200", "Impuestos por pagar", "liability"),
  account("capital", "3000", "Aportes del dueño", "equity"), account("draws", "3100", "Retiros del dueño", "equity"), account("opening", "3900", "Saldos de apertura", "equity"),
  account("sales", "4000", "Ventas", "income"), account("tips", "4010", "Propinas registradas", "income"), account("returns", "4090", "Devoluciones de ventas", "income"), account("other-income", "4100", "Otros ingresos", "income"),
  account("ingredients", "5000", "Ingredientes", "expense"), account("packaging", "5010", "Envases y embalaje", "expense"), account("rent", "5100", "Alquiler", "expense"), account("utilities", "5110", "Servicios", "expense"),
  account("labor", "5200", "Personal", "expense"), account("delivery", "5300", "Reparto y transporte", "expense"), account("marketing", "5400", "Publicidad", "expense"), account("fees", "5500", "Comisiones de cobro", "expense"), account("other-expense", "5900", "Otros gastos", "expense"),
];
export const ledgerToday = () => newYorkDateTime(Date.now()).slice(0, 10);
export const defaultLedgerConfig = (): LedgerConfig => ({ startDate: `${ledgerToday().slice(0, 4)}-01-01`, closedThrough: null, revision: 0, bankAccount: "bank", cashAccount: "cash", stripeAccount: "stripe" });
export function validLedgerDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "2000-01-01" && value <= "2100-12-31" && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
}
export function dayStart(date: string) { return parseNewYorkDateTime(`${date}T00:00`)!; }
export function moneyCents(value: string): number | null {
  const raw = value.trim().replace(/[$\s]/g, "");
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(\.\d{1,2})?$/.test(raw)) return null;
  const n = Math.round(Number(raw.replace(/,/g, "")) * 100);
  return Number.isSafeInteger(n) && Math.abs(n) <= 1_000_000_000 ? n : null;
}
export function signedLine(accountId: string, debit: number): LedgerLine { return { accountId, debit: Math.max(0, debit), credit: Math.max(0, -debit) }; }
export function validLines(lines: unknown, accounts: LedgerAccount[]): lines is LedgerLine[] {
  if (!Array.isArray(lines) || lines.length < 2 || lines.length > 30) return false;
  const ids = new Set(accounts.filter(a => !a.archived).map(a => a.id)); let debit = 0, credit = 0;
  for (const l of lines) {
    if (!l || !ids.has(l.accountId) || !Number.isSafeInteger(l.debit) || !Number.isSafeInteger(l.credit) || l.debit < 0 || l.credit < 0 || l.debit > 1_000_000_000 || l.credit > 1_000_000_000 || (l.debit === 0) === (l.credit === 0)) return false;
    debit += l.debit; credit += l.credit;
  }
  return debit > 0 && debit === credit;
}
export function entryMovement(entry: Pick<LedgerEntry, "lines">, accountId: string): number { return entry.lines.filter(l => l.accountId === accountId).reduce((s, l) => s + l.debit - l.credit, 0); }
export function entryAmount(entry: Pick<LedgerEntry, "lines">) { return entry.lines.reduce((n, l) => n + l.debit, 0); }
export function makeSimpleLines(kind: EntryKind, amount: number, moneyAccount: string, categoryId: string, otherAccount?: string): LedgerLine[] {
  const incoming = ["income", "contribution", "loan", "opening"].includes(kind);
  const counterpart = ({ contribution: "capital", withdrawal: "draws", loan: "loans", repayment: "loans", asset: "equipment", opening: "opening" } as Partial<Record<EntryKind, string>>)[kind] ?? categoryId;
  if (kind === "transfer") return [signedLine(otherAccount || "", amount), signedLine(moneyAccount, -amount)];
  return [signedLine(moneyAccount, incoming ? amount : -amount), signedLine(counterpart, incoming ? -amount : amount)];
}
export function validateSimpleAccounts(kind: EntryKind, lines: LedgerLine[], accounts: LedgerAccount[]): boolean {
  if (!validLines(lines, accounts)) return false;
  if (kind === "journal" || kind === "opening") return true;
  const money = accounts.find(a => a.id === (kind === "transfer" ? lines[1] : lines[0]).accountId);
  if (!money?.money) return false;
  const other = accounts.find(a => a.id === (kind === "transfer" ? lines[0] : lines[1]).accountId);
  if (kind === "transfer") return !!other?.money && other.id !== money.id;
  if (kind === "income") return other?.type === "income";
  if (kind === "expense") return other?.type === "expense";
  return true;
}
export function reverseLines(lines: LedgerLine[]) { return lines.map(l => ({ ...l, debit: l.credit, credit: l.debit })); }
export function statementCandidates(row: StatementRow, entries: LedgerEntry[]): LedgerEntry[] {
  return entries.filter(e => !e.reversedBy && e.kind !== "reversal" && entryMovement(e, row.accountId) === row.amountCents && Math.abs(Date.parse(e.date) - Date.parse(row.date)) <= 7 * 86400000);
}
export function orderReceivable(o: Order): Receivable | null {
  if (o.cancelledAt || o.paymentStatus === "refunded") return null;
  const amountCents = orderDue(o);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return null;
  return { id: o.id, orderNum: o.orderNum, customer: o.customerName, amountCents, ...(dueDate(o) ? { dueDate: dueDate(o) } : {}), date: o.confirmedDate || o.pickupDate, status: o.paymentStatus === "paid" ? "Diferencia pendiente" : o.stripeInvoiceStatus === "open" ? "Factura pendiente" : o.paymentMethod === "zelle" ? "Zelle por confirmar" : "Por cobrar" };
}
export function expenseCategory(e: Pick<Expense, "category">): string {
  const name = e.category.toLowerCase();
  for (const [id, terms] of Object.entries({ ingredients: /ingred|materia|harina/, packaging: /envase|pack|embal/, rent: /alquiler|renta/, utilities: /servicio|luz|electric|gas|agua|internet/, labor: /personal|sueldo|salario/, delivery: /repart|transport|envío|envio/, marketing: /publicidad|marketing/, fees: /comisi/ })) if (terms.test(name)) return id;
  return "other-expense";
}
export function ledgerReport(accounts: LedgerAccount[], entries: LedgerEntry[], from: string, to: string) {
  const period = entries.filter(e => e.date >= from && e.date <= to), asOf = entries.filter(e => e.date <= to);
  const balances = accounts.map(a => {
    const all = asOf.reduce((s, e) => s + entryMovement(e, a.id), 0), movement = period.reduce((s, e) => s + entryMovement(e, a.id), 0);
    const debit = period.reduce((s, e) => s + e.lines.filter(l => l.accountId === a.id).reduce((n, l) => n + l.debit, 0), 0);
    const credit = period.reduce((s, e) => s + e.lines.filter(l => l.accountId === a.id).reduce((n, l) => n + l.credit, 0), 0);
    return { ...a, rawBalance: all, balance: ["asset", "expense"].includes(a.type) ? all : 0 - all, movement, debit, credit };
  });
  const total = (type: AccountType, current: boolean) => balances.filter(a => a.type === type).reduce((s, a) => s + (current ? a.movement : a.rawBalance), 0);
  const income = 0 - total("income", true), expenses = total("expense", true), result = income - expenses;
  const retained = 0 - total("income", false) - total("expense", false);
  const assets = total("asset", false), liabilities = 0 - total("liability", false), equity = 0 - total("equity", false) + retained;
  const days = new Map<string, { date: string; income: number; expenses: number }>();
  const byId = new Map(accounts.map(a => [a.id, a]));
  let cashIn = 0, cashOut = 0;
  for (const e of period) {
    const day = days.get(e.date) ?? { date: e.date, income: 0, expenses: 0 };
    let cash = 0;
    for (const l of e.lines) { const a = byId.get(l.accountId); if (a?.type === "income") day.income += l.credit - l.debit; if (a?.type === "expense") day.expenses += l.debit - l.credit; if (a?.money && a.type === "asset") cash += l.debit - l.credit; }
    if (e.kind !== "opening") { cashIn += Math.max(0, cash); cashOut += Math.max(0, -cash); }
    days.set(e.date, day);
  }
  return { period, balances, income, expenses, result, assets, liabilities, equity, retained, balanced: assets === liabilities + equity, cashIn, cashOut, days: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)) };
}
function csvCell(v: string | number) { const s = String(v); return `"${(/^[\s]*[=+\-@\t\r]/.test(s) && typeof v === "string" ? "'" : "") + s.replace(/"/g, '""')}"`; }
export function ledgerCsv(accounts: LedgerAccount[], entries: LedgerEntry[]) {
  const byId = new Map(accounts.map(a => [a.id, a]));
  const rows: (string | number)[][] = [["Asiento", "Fecha", "Concepto", "Origen", "Referencia", "Contacto", "Cuenta", "Nombre", "Debe USD", "Haber USD", "Comprobante", "Anula"]];
  for (const e of entries) for (const l of e.lines) { const a = byId.get(l.accountId); rows.push([e.id, e.date, e.description, e.origin, e.reference || "", e.contact || "", a?.code || l.accountId, a?.name || "", (l.debit / 100).toFixed(2), (l.credit / 100).toFixed(2), e.receiptUrl || "", e.reversalOf || ""]); }
  return "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
}
/** RFC-style quoted cells, embedded newlines, BOM, comma/semicolon/tab exports. */
export function parseStatementCsv(text: string): string[][] {
  if (text.length > 2_000_000) throw new Error("El archivo es demasiado grande. Importa un mes por vez.");
  const first = text.split(/\r?\n/)[0], delimiter = first.includes("\t") ? "\t" : (first.match(/;/g)?.length || 0) > (first.match(/,/g)?.length || 0) ? ";" : ",";
  const rows: string[][] = [], row: string[] = []; let cell = "", quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') { if (quoted && s[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted; }
    else if (!quoted && (c === delimiter || c === "\n")) { row.push(cell.trim()); cell = ""; if (c === "\n") { if (row.some(Boolean)) rows.push([...row]); row.length = 0; } }
    else if (c !== "\r" || quoted) cell += c;
  }
  if (quoted) throw new Error("El CSV tiene comillas sin cerrar.");
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row);
  if (rows.length > 501) throw new Error("Importa como máximo 500 movimientos por archivo.");
  return rows;
}
