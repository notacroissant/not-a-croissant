import { dayStart, validLedgerDate, validLines, type LedgerAccount, type LedgerConfig, type LedgerEntry, type LedgerIssue } from "./accounting";
import { newYorkDateTime, paymentDate } from "./paymentDate";
import { adminCustomers } from "./adminCustomers";
import { purchaseStats } from "./customerRetention";
import type { Expense, Order } from "./types";

export interface WeeklySummaryPeriod {
  start: string;
  end: string;
  endExclusive: string;
  startAt: number;
  endAt: number;
}

/** The previous complete Monday–Sunday in the bakery's calendar. A retry on
 * Tuesday keeps Monday's period; daylight saving never changes its dates. */
export function weeklySummaryPeriod(now: number): WeeklySummaryPeriod {
  const monday = new Date(`${newYorkDateTime(now).slice(0, 10)}T12:00:00Z`);
  monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
  const endExclusive = monday.toISOString().slice(0, 10);
  monday.setUTCDate(monday.getUTCDate() - 1);
  const end = monday.toISOString().slice(0, 10);
  monday.setUTCDate(monday.getUTCDate() - 6);
  const start = monday.toISOString().slice(0, 10);
  return { start, end, endExclusive, startAt: dayStart(start), endAt: dayStart(endExclusive) };
}

export type WeeklySummaryConfig = LedgerConfig & {
  complete?: boolean;
  syncToken?: string | null;
  syncUntil?: number;
  stripeReadAt?: number;
};

export interface WeeklySummarySource {
  config: WeeklySummaryConfig | null;
  accounts: LedgerAccount[];
  entries: LedgerEntry[];
  orders: Order[];
  /** Only checked against the ledger; never added to its expenses again. */
  legacyExpenses: Expense[];
  issues: LedgerIssue[];
  pendingInvoiceDates: (string | null)[];
  readsComplete: boolean;
}

export interface WeeklySummary {
  periodStart: string;
  periodEnd: string;
  paidCount: number;
  revenueCents: number;
  pendingCents: number;
  topProduct: string | null;
  buyers?: { current: number; previous: number; returning: number };
  /** Registered ledger expenses excluding the separately displayed Stripe fees. */
  expenseCents: number;
  stripeFeeCents: number;
  netCents: number | null;
  accountingComplete: boolean;
  accountingNote: string | null;
}

const integerCents = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const periodContains = (date: string, period: WeeklySummaryPeriod) => date >= period.start && date < period.endExclusive;
const automaticSource = (entry: LedgerEntry) => /^(expense|order|stripe):/.test(entry.sourceKey || "");

/** Same dated debit/credit basis as the accounting report. Bills are not added:
 * each actual partial payment already has its own ledger entry. Originals and
 * reversals both contribute on their own dates, including cross-week reversals. */
export function calculateWeeklySummary(source: WeeklySummarySource, period: WeeklySummaryPeriod): WeeklySummary {
  const reasons = new Set<string>();
  const config = source.config;
  if (!source.readsComplete) reasons.add("No se pudo leer el libro completo.");
  if (!config || config.complete !== true || config.lastSyncError || config.syncToken) {
    reasons.add("La importación del libro está pendiente o incompleta.");
  }
  if (!config || !validLedgerDate(config.startDate) || config.startDate > period.start) {
    reasons.add("El libro no cubre todo este periodo.");
  }
  // stripeReadAt marks the START of the successful import. A job begun before
  // Monday midnight and finished afterwards does not cover the whole week.
  if (!config || !Number.isSafeInteger(config.lastSyncAt) || (config.lastSyncAt || 0) < period.endAt
    || !Number.isSafeInteger(config.stripeReadAt) || (config.stripeReadAt || 0) < period.endAt) {
    reasons.add("Falta una sincronización completa posterior al cierre de la semana.");
  }
  if (source.issues.some(issue => issue.blocking)) reasons.add("El libro aún tiene diferencias que impiden el cierre.");
  if (source.pendingInvoiceDates.some(date => !validLedgerDate(date) || date <= period.end)) {
    reasons.add("Hay facturas del periodo pendientes de revisar.");
  }

  const accounts = new Map(source.accounts.map(account => [account.id, account]));
  if (accounts.size !== source.accounts.length || !source.accounts.some(account => account.type === "income")
    || !source.accounts.some(account => account.type === "expense")) reasons.add("El catálogo contable está incompleto.");
  // Archiving an account does not invalidate its historical movements.
  const historicalAccounts = source.accounts.map(account => ({ ...account, archived: false }));
  const validEntries = source.entries.filter(entry => {
    const valid = validLedgerDate(entry.date) && validLines(entry.lines, historicalAccounts);
    if (!valid) reasons.add("Hay asientos con fecha, importe o cuentas inválidos.");
    return valid;
  });
  const byId = new Map(validEntries.map(entry => [entry.id, entry]));
  if (byId.size !== validEntries.length) reasons.add("Hay asientos repetidos en la lectura.");
  const activeSources = new Map<string, LedgerEntry[]>();
  for (const entry of validEntries) {
    if (entry.reversedBy && !byId.has(entry.reversedBy)) reasons.add("Falta una anulación del libro.");
    if (entry.reversalOf && !byId.has(entry.reversalOf)) reasons.add("Falta el asiento original de una anulación.");
    if (automaticSource(entry) && !entry.reversedBy && !entry.reversalOf && entry.kind !== "reversal") {
      const current = activeSources.get(entry.sourceKey!) || [];
      current.push(entry);
      activeSources.set(entry.sourceKey!, current);
    }
  }
  if ([...activeSources.values()].some(entries => entries.length > 1)) {
    reasons.add("Hay importaciones duplicadas pendientes de revisar.");
  }

  // Detect legacy expenses added, changed or deleted since the last import.
  // Their amount is a completeness check, never a second source of totals.
  const legacy = new Map(source.legacyExpenses.map(expense => [expense.id, expense]));
  if (source.legacyExpenses.some(expense => !validLedgerDate(expense.date) || !integerCents(expense.amountCents) || expense.amountCents <= 0)) {
    reasons.add("Hay gastos antiguos sin una fecha o un importe verificables.");
  }
  const relevantLegacy = new Set(source.legacyExpenses.filter(expense => periodContains(expense.date, period)).map(expense => expense.id));
  for (const entry of validEntries) if (entry.sourceKey?.startsWith("expense:") && !entry.reversedBy
    && !entry.reversalOf && entry.kind !== "reversal" && periodContains(entry.date, period)) relevantLegacy.add(entry.sourceKey.slice(8));
  for (const id of relevantLegacy) {
    const expense = legacy.get(id), entries = activeSources.get(`expense:${id}`) || [];
    const entry = entries[0];
    const amount = entry?.lines.reduce((sum, line) => sum + (accounts.get(line.accountId)?.type === "expense" ? line.debit - line.credit : 0), 0);
    if (!expense || !validLedgerDate(expense.date) || !integerCents(expense.amountCents) || entries.length !== 1
      || entry.date !== expense.date || amount !== expense.amountCents) reasons.add("Hay gastos antiguos que aún no coinciden con su importación al libro.");
  }

  let revenueCents = 0, totalExpenseCents = 0, stripeFeeCents = 0;
  for (const entry of validEntries) {
    if (!periodContains(entry.date, period)) continue;
    const original = entry.reversalOf ? byId.get(entry.reversalOf) : undefined;
    const stripe = entry.origin === "stripe" || original?.origin === "stripe" || entry.sourceKey?.startsWith("stripe:");
    for (const line of entry.lines) {
      const account = accounts.get(line.accountId)!;
      if (account.type === "income") revenueCents += line.credit - line.debit;
      if (account.type === "expense") {
        totalExpenseCents += line.debit - line.credit;
        if (stripe && line.accountId === "fees") stripeFeeCents += line.debit - line.credit;
      }
    }
  }

  // Operational figures keep their own explicit scope: dated receipts, and
  // the current unpaid balance of orders created within this same week.
  const paid = source.orders.filter(order => {
    const at = paymentDate(order);
    return at !== null && at >= period.startAt && at < period.endAt && ["paid", "refunded"].includes(order.paymentStatus);
  });
  let pendingCents = 0;
  for (const order of source.orders) {
    if (!Number.isSafeInteger(order.createdAt) || order.createdAt < period.startAt || order.createdAt >= period.endAt
      || order.cancelledAt || !["pending", "failed"].includes(order.paymentStatus)) continue;
    if (integerCents(order.totalCents)) pendingCents += order.totalCents;
    else reasons.add("Hay pedidos con importes pendientes inválidos.");
  }
  const units = new Map<string, { name: string; units: number }>();
  for (const order of paid) for (const item of order.items || []) {
    if (typeof item.name !== "string" || !Number.isFinite(item.qty) || item.qty <= 0) continue;
    const key = item.productId || item.name, current = units.get(key) || { name: item.name, units: 0 };
    current.units += item.qty;
    units.set(key, current);
  }
  const top = [...units.values()].sort((left, right) => right.units - left.units || left.name.localeCompare(right.name))[0];
  const expenseCents = totalExpenseCents - stripeFeeCents;
  const net = revenueCents - totalExpenseCents;
  if (![revenueCents, expenseCents, stripeFeeCents, pendingCents, net].every(Number.isSafeInteger)) {
    throw new Error("Weekly summary money exceeds safe integer bounds");
  }
  const accountingComplete = reasons.size === 0;
  const buyers = source.readsComplete ? weeklyBuyers(source.orders, period) : undefined;
  return { periodStart: period.start, periodEnd: period.end, paidCount: paid.length, revenueCents, pendingCents, buyers,
    expenseCents, stripeFeeCents, netCents: accountingComplete ? net : null, accountingComplete,
    accountingNote: accountingComplete ? null : [...reasons].join(" "), topProduct: top ? `${top.name} (${top.units} u)` : null };
}

// Keep the directory's grouping and net purchase rules. Unknown dates cannot
// place a buyer in either week or establish an earlier purchase.
function weeklyBuyers(orders: Order[], period: WeeklySummaryPeriod) {
  const previousStart = weeklySummaryPeriod(period.startAt).startAt;
  const counts = { current: 0, previous: 0, returning: 0 };
  for (const customer of adminCustomers(orders, {})) {
    const bought = (from: number, until: number) => {
      const selected = customer.orders.filter(o => {
        const at = paymentDate(o.prepaidPlan ?? o);
        return at !== null && at >= from && at < until;
      });
      return selected.length > 0 && !!purchaseStats({ ...customer, orders: selected }, "all", period.end);
    };
    if (bought(previousStart, period.startAt)) counts.previous++;
    if (bought(period.startAt, period.endAt)) {
      counts.current++;
      if (bought(0, period.startAt)) counts.returning++;
    }
  }
  return counts;
}

/** A report is one event per recipient and calendar period, independent of a
 * deployment, a rerun's timestamp, recipient casing, or changes to the body. */
export function weeklySummaryDeliveryKey(summary: Pick<WeeklySummary, "periodStart" | "periodEnd">, to: string): string {
  return `weekly-summary:v1:${summary.periodStart}:${summary.periodEnd}:${to.trim().toLowerCase()}`;
}
