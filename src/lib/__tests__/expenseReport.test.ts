import { describe, expect, it } from "vitest";
import { DEFAULT_ACCOUNTS, makeSimpleLines, reverseLines, signedLine, type AccountingData, type Bill, type LedgerEntry } from "../accounting";
import { expenseCsv, expenseReport, pendingExpenseCsv, type ExpenseFilters } from "../expenseReport";

const filters: ExpenseFilters = { from: "2026-10-01", to: "2026-10-31", today: "2026-10-26" };
const entry = (id: string, overrides: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id, date: "2026-10-10", description: "Harina", kind: "expense", origin: "manual",
  contact: "Proveedor", lines: makeSimpleLines("expense", 1000, "bank", "ingredients"),
  createdAt: 1, createdBy: "admin", ...overrides,
});
const bill = (id: string, overrides: Partial<Bill> = {}): Bill => ({
  id, direction: "payable", contact: "Proveedor", reference: "F-1", description: "Compra de harina",
  date: "2026-10-01", dueDate: "2026-10-20", categoryId: "ingredients", amountCents: 3000,
  paidCents: 0, ...overrides,
});
const data = (entries: LedgerEntry[] = [], bills: Bill[] = []): Pick<AccountingData, "accounts" | "entries" | "bills"> => ({ accounts: DEFAULT_ACCOUNTS, entries, bills });

describe("expense report", () => {
  it("counts expense lines inside income entries and never treats the full Stripe sale as a cost", () => {
    const stripe = entry("stripe", { origin: "stripe", kind: "income", contact: "", reference: "bt_1",
      lines: [signedLine("stripe", 2883), signedLine("fees", 117), signedLine("sales", -3000)] });
    const report = expenseReport(data([stripe]), filters);
    expect(report.totals).toMatchObject({ netCents: 117, entryCount: 1, missingReceiptCount: 0 });
    expect(report.rows[0]).toMatchObject({ amountCents: 117, supplier: "Stripe" });
    expect(report.categories).toEqual([{ id: "fees", label: "Comisiones de cobro", amountCents: 117, count: 1 }]);
    expect(expenseCsv(report.rows)).toContain('"1.17","Referencia Stripe"');
  });

  it("keeps unpaid bills separate and counts each partial payment only through its entry", () => {
    const source = bill("supplier", { paidCents: 1200 });
    const payments = [entry("pay1", { origin: "bill", sourceKey: "bill:supplier", lines: makeSimpleLines("expense", 700, "bank", "ingredients") }),
      entry("pay2", { origin: "bill", sourceKey: "bill:supplier", lines: makeSimpleLines("expense", 500, "cash", "ingredients") })];
    const report = expenseReport(data(payments, [source]), filters);
    expect(report.totals).toMatchObject({ netCents: 1200, payableCents: 1800, overdueCents: 1800, payableCount: 1, missingReceiptCount: 1 });
    expect(report.rows.map(row => row.receiptKey)).toEqual(["bill:supplier", "bill:supplier"]);
    expect(report.pending[0]).toMatchObject({ paidCents: 1200, balanceCents: 1800 });
  });

  it("preserves dated reversals and the supplier even outside the original period", () => {
    const original = entry("payment", { origin: "bill", sourceKey: "bill:b1", contact: "Café Central", reference: "F-44", reversedBy: "undo" });
    const reversal = entry("undo", { date: "2026-11-02", kind: "reversal", contact: "", reference: "", description: "Anulación",
      reversalOf: original.id, lines: reverseLines(original.lines) });
    const source = bill("b1", { paidCents: 0, contact: "Café Central" });
    const current = data([original, reversal], [source]);
    expect(expenseReport(current, filters).totals).toMatchObject({ netCents: 1000, missingReceiptCount: 0, payableCents: 3000 });
    const november = expenseReport(current, { ...filters, from: "2026-11-01", to: "2026-11-30" });
    expect(november.totals).toMatchObject({ netCents: -1000, missingReceiptCount: 0 });
    expect(november.rows[0]).toMatchObject({ supplier: "Café Central", reference: "F-44", receiptKey: "bill:b1", isReversal: true });
    expect(november.suppliers).toEqual([{ id: "cafe central", label: "Café Central", amountCents: -1000, count: 1 }]);
    expect(expenseReport(current, { ...filters, to: "2026-11-30" }).totals.netCents).toBe(0);
  });

  it("projects a category filter onto that category instead of repeating the full journal amount", () => {
    const mixed = entry("mixed", { kind: "journal", lines: [signedLine("bank", -750), signedLine("cash", -750), signedLine("ingredients", 600), signedLine("packaging", 900)] });
    const all = expenseReport(data([mixed]), filters);
    expect(all.totals.netCents).toBe(1500);
    expect(all.categories.map(row => row.amountCents)).toEqual([900, 600]);
    const ingredients = expenseReport(data([mixed]), { ...filters, categoryId: "ingredients" });
    expect(ingredients.totals.netCents).toBe(600);
    expect(ingredients.rows[0].categories).toHaveLength(1);
    expect(ingredients.suppliers[0].amountCents).toBe(600);
    expect(expenseCsv(ingredients.rows)).toContain('"6.00"');
    // The source has no allocation of category costs to each money account.
    const account = expenseReport(data([mixed]), { ...filters, paymentAccountId: "bank" });
    expect(account.totals.netCents).toBe(1500);
    expect(account.rows[0].paymentAccounts.map(row => row.id)).toEqual(["bank", "cash"]);
    expect(expenseReport(data([mixed]), { ...filters, paymentAccountId: "credit-card" }).rows).toHaveLength(0);
  });

  it("keeps archived categories, negative adjustments and zero-net category reclassifications", () => {
    const reclass = entry("reclass", { kind: "journal", lines: [signedLine("ingredients", -1000), signedLine("packaging", 1000)] });
    const adjustment = entry("adjustment", { kind: "journal", lines: [signedLine("bank", 200), signedLine("ingredients", -200)] });
    const input = data([reclass, adjustment]);
    input.accounts = DEFAULT_ACCOUNTS.map(account => account.id === "ingredients" ? { ...account, archived: true } : account);
    const report = expenseReport(input, filters);
    expect(report.totals.netCents).toBe(-200);
    expect(report.rows).toHaveLength(2);
    expect(report.categories.find(row => row.id === "ingredients")?.amountCents).toBe(-1200);
    expect(report.categories.find(row => row.id === "packaging")?.amountCents).toBe(1000);
  });

  it("deduplicates source documents for missing receipts and inherits a bill's attachment", () => {
    const first = entry("p1", { origin: "bill", sourceKey: "bill:invoice", receiptUrl: null });
    const second = entry("p2", { origin: "bill", sourceKey: "bill:invoice", receiptUrl: null });
    const original = entry("void", { reversedBy: "undo" });
    const undo = entry("undo", { kind: "reversal", reversalOf: "void", lines: reverseLines(original.lines) });
    const input = data([first, first, second, original, undo], [bill("invoice", { amountCents: 5000, paidCents: 2000 })]);
    const report = expenseReport(input, filters);
    expect(report.rows).toHaveLength(4);
    expect(report.totals).toMatchObject({ netCents: 2000, missingReceiptCount: 1 });
    input.bills[0] = { ...input.bills[0], receiptUrl: "https://example.invalid/receipt" };
    const attached = expenseReport(input, filters);
    expect(attached.totals.missingReceiptCount).toBe(0);
    expect(attached.rows.find(row => row.id === "p1")?.receiptUrl).toBe("https://example.invalid/receipt");
  });

  it("shows current payables across all document dates, excludes settled/cancelled/receivable bills and keeps due-today separate", () => {
    const bills = [bill("old", { date: "2025-01-01", dueDate: "2025-01-31", amountCents: 4000, paidCents: 1500 }),
      bill("today", { dueDate: filters.today }), bill("future", { date: "2027-01-01", dueDate: "2027-01-31" }),
      bill("cancelled", { cancelledAt: 123 }), bill("settled", { paidCents: 3000 }), bill("receivable", { direction: "receivable" })];
    const report = expenseReport(data([], bills), { ...filters, paymentAccountId: "cash" });
    expect(report.totals).toMatchObject({ netCents: 0, payableCents: 8500, overdueCents: 2500, payableCount: 3, overdueCount: 1 });
    expect(report.pending.map(row => row.id)).toEqual(["old", "today", "future"]);
    expect(report.pending.find(row => row.id === "today")?.overdue).toBe(false);
  });

  it("filters normalized suppliers/descriptions/references while keeping totals and breakdowns consistent", () => {
    const one = entry("one", { contact: "Café  Central", reference: "F-22" });
    const other = entry("other", { contact: "Otro", lines: makeSimpleLines("expense", 2500, "cash", "packaging") });
    const input = data([one, other], [bill("match", { contact: "CAFÉ Central" }), bill("not", { contact: "Otro", categoryId: "packaging" })]);
    const report = expenseReport(input, { ...filters, query: "  CAFE central  ", categoryId: "ingredients" });
    expect(report.rows.map(row => row.id)).toEqual(["one"]);
    expect(report.pending.map(row => row.id)).toEqual(["match"]);
    expect(report.totals).toMatchObject({ netCents: 1000, payableCents: 3000 });
    expect(report.months).toEqual([{ month: "2026-10", amountCents: 1000, count: 1 }]);
    expect(expenseReport(input, { ...filters, query: "F-22" }).rows).toHaveLength(1);
  });

  it("fills empty months, uses inclusive dates and rejects invalid date ranges without hiding current payables", () => {
    const input = data([entry("first", { date: "2026-09-01" }), entry("last", { date: "2026-11-30" }), entry("outside", { date: "2026-12-01" })], [bill("open")]);
    const report = expenseReport(input, { ...filters, from: "2026-09-01", to: "2026-11-30" });
    expect(report.months).toEqual([{ month: "2026-09", amountCents: 1000, count: 1 }, { month: "2026-10", amountCents: 0, count: 0 }, { month: "2026-11", amountCents: 1000, count: 1 }]);
    const invalid = expenseReport(input, { ...filters, from: "2026-02-30" });
    expect(invalid.rows).toEqual([]); expect(invalid.months).toEqual([]); expect(invalid.totals.payableCents).toBe(3000);
  });
});

describe("expense exports", () => {
  it("escapes formulas and quoted newlines while retaining signed exact money and withholding receipt URLs", () => {
    const source = entry("csv", { description: ' =HYPERLINK("bad")\nline', contact: "+supplier", reference: "@formula", receiptUrl: "https://example.invalid/private-token",
      kind: "journal", lines: [signedLine("bank", 105), signedLine("ingredients", -105)] });
    const output = expenseCsv(expenseReport(data([source]), filters).rows);
    expect(output.startsWith("\uFEFF")).toBe(true);
    expect(output).toContain('"\' =HYPERLINK(""bad"")\nline"');
    expect(output).toContain('"\'+supplier"'); expect(output).toContain('"\'@formula"');
    expect(output).toContain('"-1.05"'); expect(output).not.toContain("private-token");
    expect(output).toContain('"Adjunto"');
  });

  it("exports pending totals, paid amounts and open balances separately without changing them into expenses", () => {
    const source = bill("csv-bill", { contact: "=supplier", amountCents: 12345, paidCents: 2345 });
    const report = expenseReport(data([], [source]), filters);
    const output = pendingExpenseCsv(report.pending);
    expect(output).toContain('"123.45","23.45","100.00","Vencido"');
    expect(output).toContain('"\'=supplier"'); expect(report.totals.netCents).toBe(0);
    expect(output).not.toContain("receiptUrl");
  });
});
