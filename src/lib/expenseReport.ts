import { validLedgerDate, type AccountingData, type Bill, type LedgerEntry } from "./accounting";

export interface ExpenseFilters {
  from: string;
  to: string;
  today: string;
  categoryId?: string;
  paymentAccountId?: string;
  query?: string;
}
export interface ExpenseCategoryAmount { id: string; label: string; amountCents: number }
export interface ExpenseRow {
  id: string;
  entry: LedgerEntry;
  date: string;
  description: string;
  supplier: string;
  reference: string;
  amountCents: number;
  categories: ExpenseCategoryAmount[];
  paymentAccounts: { id: string; label: string }[];
  receiptUrl: string | null;
  receiptKey: string;
  isReversal: boolean;
  isReversed: boolean;
}
export interface PendingExpenseRow {
  id: string;
  bill: Bill;
  supplier: string;
  description: string;
  reference: string;
  categoryId: string;
  categoryLabel: string;
  amountCents: number;
  paidCents: number;
  balanceCents: number;
  dueDate: string;
  overdue: boolean;
  receiptUrl: string | null;
}
export interface ExpenseBreakdown { id: string; label: string; amountCents: number; count: number }
export interface ExpenseMonth { month: string; amountCents: number; count: number }
export interface ExpenseReport {
  rows: ExpenseRow[];
  pending: PendingExpenseRow[];
  totals: {
    netCents: number;
    entryCount: number;
    missingReceiptCount: number;
    payableCents: number;
    overdueCents: number;
    payableCount: number;
    overdueCount: number;
  };
  categories: ExpenseBreakdown[];
  suppliers: ExpenseBreakdown[];
  months: ExpenseMonth[];
}

const normalized = (value: string) => value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
const label = (value: string | undefined) => value?.trim().replace(/\s+/g, " ") || "";
const sum = <T>(rows: T[], amount: (row: T) => number) => rows.reduce((total, row) => total + amount(row), 0);

/**
 * Reports signed expense-account movements, not entire journal amounts or cash
 * outflows. This includes fees inside Stripe income entries and dated reversals.
 * Pending bills remain a separate current balance; payments already have entries.
 */
export function expenseReport(
  data: Pick<AccountingData, "accounts" | "entries" | "bills">,
  filters: ExpenseFilters,
): ExpenseReport {
  const accounts = new Map(data.accounts.map(account => [account.id, account]));
  const entries = new Map(data.entries.map(entry => [entry.id, entry]));
  const bills = new Map(data.bills.map(bill => [bill.id, bill]));
  const query = normalized(filters.query || "");
  const validRange = validLedgerDate(filters.from) && validLedgerDate(filters.to) && filters.from <= filters.to;
  const validToday = validLedgerDate(filters.today);
  const rows: ExpenseRow[] = [];

  // A reference map also prevents accidentally counting the same document twice
  // if callers compose multiple pages of an accounting read.
  for (const entry of entries.values()) {
    if (!validRange || entry.date < filters.from || entry.date > filters.to) continue;
    const categoryAmounts = new Map<string, number>();
    const relatedAccounts = new Map<string, { id: string; label: string }>();
    for (const line of entry.lines) {
      const account = accounts.get(line.accountId);
      if (account?.money) relatedAccounts.set(account.id, { id: account.id, label: account.name });
      // Archived categories still describe historical movements.
      if (account?.type === "expense" && (!filters.categoryId || account.id === filters.categoryId)) {
        categoryAmounts.set(account.id, (categoryAmounts.get(account.id) || 0) + line.debit - line.credit);
      }
    }
    const categories = [...categoryAmounts].filter(([, amountCents]) => amountCents !== 0)
      .map(([id, amountCents]) => ({ id, label: accounts.get(id)!.name, amountCents }));
    if (!categories.length || (filters.paymentAccountId && !relatedAccounts.has(filters.paymentAccountId))) continue;

    // Reversals deliberately preserve the original supplier/reference for useful
    // net breakdowns, even when that original is outside the chosen period.
    const original = entry.reversalOf ? entries.get(entry.reversalOf) || entry : entry;
    const sourceKey = original.sourceKey || entry.sourceKey || "";
    const bill = sourceKey.startsWith("bill:") ? bills.get(sourceKey.slice(5)) : undefined;
    const supplier = label(entry.contact) || label(original.contact) || label(bill?.contact)
      || label(entry.invoice?.supplier) || label(original.invoice?.supplier)
      || (original.origin === "stripe" ? "Stripe" : "Sin proveedor");
    const reference = label(entry.reference) || label(original.reference) || label(bill?.reference);
    const paymentAccounts = [...relatedAccounts.values()];
    const receiptUrl = entry.receiptUrl || original.receiptUrl || bill?.receiptUrl || null;
    if (query && !normalized([entry.description, original.description, supplier, reference,
      ...categories.map(category => category.label), ...paymentAccounts.map(account => account.label)].join(" ")).includes(query)) continue;
    rows.push({
      id: entry.id, entry, date: entry.date, description: entry.description, supplier, reference,
      amountCents: sum(categories, category => category.amountCents), categories, paymentAccounts,
      receiptUrl, receiptKey: sourceKey || `entry:${original.id}`,
      isReversal: entry.kind === "reversal" || !!entry.reversalOf,
      isReversed: !!entry.reversedBy,
    });
  }
  rows.sort((a, b) => b.date.localeCompare(a.date) || b.entry.createdAt - a.entry.createdAt || a.id.localeCompare(b.id));

  const pending: PendingExpenseRow[] = [...bills.values()].flatMap(bill => {
    if (bill.direction !== "payable" || bill.cancelledAt || bill.paidCents >= bill.amountCents
      || (filters.categoryId && bill.categoryId !== filters.categoryId)) return [];
    const categoryLabel = accounts.get(bill.categoryId)?.name || bill.categoryId;
    const supplier = label(bill.contact) || "Sin proveedor";
    if (query && !normalized([supplier, bill.description, bill.reference, categoryLabel].join(" ")).includes(query)) return [];
    return [{
      id: bill.id, bill, supplier, description: bill.description, reference: bill.reference,
      categoryId: bill.categoryId, categoryLabel, amountCents: bill.amountCents, paidCents: bill.paidCents,
      balanceCents: bill.amountCents - bill.paidCents, dueDate: bill.dueDate,
      overdue: validToday && bill.dueDate < filters.today, receiptUrl: bill.receiptUrl || null,
    }];
  }).sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));

  const byCategory = new Map<string, ExpenseBreakdown>();
  const bySupplier = new Map<string, ExpenseBreakdown>();
  const byMonth = new Map<string, ExpenseMonth>();
  if (validRange) {
    let [year, month] = filters.from.slice(0, 7).split("-").map(Number);
    while (`${year}-${String(month).padStart(2, "0")}` <= filters.to.slice(0, 7)) {
      const key = `${year}-${String(month).padStart(2, "0")}`;
      byMonth.set(key, { month: key, amountCents: 0, count: 0 });
      month += 1;
      if (month === 13) { month = 1; year += 1; }
    }
  }
  const add = (map: Map<string, ExpenseBreakdown>, id: string, name: string, cents: number) => {
    const current = map.get(id) || { id, label: name, amountCents: 0, count: 0 };
    current.amountCents += cents; current.count += 1; map.set(id, current);
  };
  for (const row of rows) {
    for (const category of row.categories) add(byCategory, category.id, category.label, category.amountCents);
    add(bySupplier, normalized(row.supplier), row.supplier, row.amountCents);
    const month = byMonth.get(row.date.slice(0, 7));
    if (month) { month.amountCents += row.amountCents; month.count += 1; }
  }
  const breakdown = (map: Map<string, ExpenseBreakdown>) => [...map.values()]
    .sort((a, b) => b.amountCents - a.amountCents || a.label.localeCompare(b.label));
  // A bill's partial payments share one document. Cancelled originals and their
  // reversals need no new receipt. Imported Stripe fees have provider evidence.
  const missing = new Set(rows.filter(row => !row.receiptUrl && !row.isReversal
    && !row.isReversed && row.entry.origin !== "stripe").map(row => row.receiptKey));
  const overdue = pending.filter(row => row.overdue);
  return {
    rows, pending,
    totals: {
      netCents: sum(rows, row => row.amountCents), entryCount: rows.length,
      missingReceiptCount: missing.size,
      payableCents: sum(pending, row => row.balanceCents), overdueCents: sum(overdue, row => row.balanceCents),
      payableCount: pending.length, overdueCount: overdue.length,
    },
    categories: breakdown(byCategory), suppliers: breakdown(bySupplier), months: [...byMonth.values()],
  };
}

type CsvCell = string | { cents: number };
function exactMoney(cents: number): string {
  const absolute = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.trunc(absolute / 100)}.${String(absolute % 100).padStart(2, "0")}`;
}
function csv(rows: CsvCell[][]): string {
  return "\uFEFF" + rows.map(row => row.map(value => {
    const numeric = typeof value !== "string";
    let text = numeric ? exactMoney(value.cents) : value;
    if (!numeric && /^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }).join(",")).join("\r\n");
}

/** Exports the same filtered, projected expense amounts shown on screen. */
export function expenseCsv(rows: ExpenseRow[]): string {
  return csv([
    ["ID", "Fecha", "Concepto", "Proveedor", "Referencia", "Categorías", "Cuentas relacionadas", "Gasto neto USD", "Comprobante", "Estado"],
    ...rows.map(row => [row.id, row.date, row.description, row.supplier, row.reference,
      row.categories.map(category => category.label).join(" · "), row.paymentAccounts.map(account => account.label).join(" · "),
      { cents: row.amountCents }, row.receiptUrl ? "Adjunto" : row.entry.origin === "stripe" ? "Referencia Stripe" : "Sin archivo",
      row.isReversal ? "Anulación / ajuste" : row.isReversed ? "Anulado" : "Registrado"]),
  ]);
}

/** Pending balances are current and do not constitute expenses already paid. */
export function pendingExpenseCsv(rows: PendingExpenseRow[]): string {
  return csv([
    ["ID", "Fecha del documento", "Vencimiento", "Proveedor", "Concepto", "Referencia", "Categoría", "Total USD", "Pagado USD", "Pendiente USD", "Estado", "Comprobante"],
    ...rows.map(row => [row.id, row.bill.date, row.dueDate, row.supplier, row.description, row.reference, row.categoryLabel,
      { cents: row.amountCents }, { cents: row.paidCents }, { cents: row.balanceCents },
      row.overdue ? "Vencido" : row.paidCents ? "Pago parcial" : "Pendiente", row.receiptUrl ? "Adjunto" : "Sin archivo"]),
  ]);
}
