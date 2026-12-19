import { describe, expect, it } from "vitest";
import { DEFAULT_ACCOUNTS, ledgerReport, reverseLines, signedLine, type LedgerEntry } from "../accounting";
import { calculateWeeklySummary, weeklySummaryDeliveryKey, weeklySummaryPeriod, type WeeklySummarySource } from "../weeklySummary";
import type { Expense, Order } from "../types";

const now = Date.parse("2026-10-26T13:00:00Z"), period = weeklySummaryPeriod(now);
const entry = (id: string, amount = 1000, patch: Partial<LedgerEntry> = {}): LedgerEntry => ({
  id, date: "2026-10-20", description: "Expense", kind: "expense", origin: "manual",
  lines: [signedLine("ingredients", amount), signedLine("bank", -amount)], createdAt: now, createdBy: "test", ...patch,
});
const source = (patch: Partial<WeeklySummarySource> = {}): WeeklySummarySource => ({
  config: { startDate: "2026-01-01", closedThrough: null, revision: 1, bankAccount: "bank", cashAccount: "cash", stripeAccount: "stripe",
    complete: true, lastSyncAt: now, stripeReadAt: now - 60_000 },
  accounts: DEFAULT_ACCOUNTS, entries: [], orders: [], legacyExpenses: [], issues: [], pendingInvoiceDates: [], readsComplete: true, ...patch,
});
const summary = (patch: Partial<WeeklySummarySource> = {}) => calculateWeeklySummary(source(patch), period);
const order = (id: string, patch: Partial<Order> = {}) => ({ id, createdAt: period.startAt, paidAt: period.startAt,
  paymentStatus: "paid", items: [], totalCents: 90000, ...patch }) as Order;

describe("complete business weeks in New York", () => {
  it("compares identified buyers once per week and excludes undated and reversed sales", () => {
    const orders = [
      order("prior", { userId: "repeat", paidAt: period.startAt - 1 }),
      order("older", { userId: "older", paidAt: period.startAt - 15 * 86400000 }),
      order("current", { userId: "repeat" }), order("again", { userId: "repeat" }),
      order("returning", { userId: "older" }), order("new", { userId: "new" }),
      order("unknown"), order("undated", { userId: "new", paidAt: null }),
      order("cancel", { userId: "excluded", cancelledAt: now }),
      order("refund", { userId: "refund", paymentStatus: "refunded" }),
      order("test", { userId: "test", adminNote: "pedido de prueba" }),
    ];
    expect(summary({ orders }).buyers).toEqual({ current: 3, previous: 1, returning: 2 });
    expect(summary({ orders, readsComplete: false }).buyers).toBeUndefined();
  });
  it("keeps the same previous Monday–Sunday throughout retries that week", () => {
    expect(period).toEqual({ start: "2026-10-19", end: "2026-10-25", endExclusive: "2026-10-26",
      startAt: Date.parse("2026-10-19T04:00:00Z"), endAt: Date.parse("2026-10-26T04:00:00Z") });
    expect(weeklySummaryPeriod(Date.parse("2026-11-02T03:59:59Z"))).toEqual(period);
    expect(weeklySummaryPeriod(Date.parse("2026-10-27T17:00:00Z"))).toEqual(period);
  });
  it("uses New York midnight across both daylight saving changes", () => {
    const spring = weeklySummaryPeriod(Date.parse("2026-03-09T13:00:00Z"));
    expect(spring).toMatchObject({ start: "2026-03-02", end: "2026-03-08" });
    expect(spring.endAt - spring.startAt).toBe(167 * 3_600_000);
    const fall = weeklySummaryPeriod(Date.parse("2026-11-02T13:00:00Z"));
    expect(fall).toMatchObject({ start: "2026-10-26", end: "2026-11-01" });
    expect(fall.endAt - fall.startAt).toBe(169 * 3_600_000);
  });
});

describe("ledger-based weekly money", () => {
  it("includes new direct expenses and each invoice payment once, without double-counting a legacy import", () => {
    const entries = [entry("direct", 1200), entry("partial-1", 300, { origin: "bill", sourceKey: "bill:invoice" }),
      entry("partial-2", 200, { origin: "bill", sourceKey: "bill:invoice" }),
      entry("legacy", 450, { origin: "expense", sourceKey: "expense:old" })];
    expect(summary({ entries, legacyExpenses: [{ id: "old", amountCents: 450, date: "2026-10-20" } as Expense] }))
      .toMatchObject({ expenseCents: 2150, netCents: -2150, accountingComplete: true });
  });
  it("preserves the accounting report's cancellation and replacement arithmetic", () => {
    const old = entry("old", 1000, { origin: "expense", sourceKey: "expense:old", reversedBy: "reverse" });
    const reversal = entry("reverse", 0, { kind: "reversal", origin: "system", reversalOf: old.id,
      sourceKey: old.sourceKey, lines: reverseLines(old.lines) });
    const replacement = entry("new", 1300, { origin: "expense", sourceKey: "expense:old" });
    const entries = [old, reversal, replacement];
    const expected = ledgerReport(DEFAULT_ACCOUNTS, entries, period.start, period.end);
    expect(summary({ entries, legacyExpenses: [{ id: "old", amountCents: 1300, date: "2026-10-20" } as Expense] }))
      .toMatchObject({ expenseCents: expected.expenses, netCents: expected.result, accountingComplete: true });
    expect(expected.expenses).toBe(1300);
  });
  it("keeps a later-week reversal on its own date instead of deleting the historical expense", () => {
    const old = entry("before", 1000, { date: "2026-10-18", reversedBy: "reverse" });
    const reversal = entry("reverse", 0, { kind: "reversal", reversalOf: old.id, lines: reverseLines(old.lines) });
    const entries = [old, reversal];
    expect(summary({ entries })).toMatchObject({ expenseCents: -1000, netCents: 1000, accountingComplete: true });
    const previous = weeklySummaryPeriod(Date.parse("2026-10-19T13:00:00Z"));
    expect(calculateWeeklySummary(source({ entries }), previous)).toMatchObject({ expenseCents: 1000, netCents: -1000 });
  });
  it("uses ledger receipt/refund dates and subtracts imported Stripe fees exactly once", () => {
    const receipt = entry("charge", 0, { origin: "stripe", kind: "income", sourceKey: "stripe:charge",
      lines: [signedLine("stripe", 9670), signedLine("fees", 330), signedLine("sales", -10000)] });
    const refund = entry("refund", 0, { origin: "stripe", kind: "refund", sourceKey: "stripe:refund",
      lines: [signedLine("returns", 500), signedLine("stripe", -500)] });
    const entries = [receipt, refund, entry("manual", 1500), entry("outside", 5000, { date: "2026-10-26" })];
    expect(summary({ entries, orders: [order("paid", { totalCents: 500000, tipCents: 5000, refundedCents: 2000 })] }))
      .toMatchObject({ paidCount: 1, revenueCents: 9500, expenseCents: 1500, stripeFeeCents: 330, netCents: 7670, accountingComplete: true });
  });
  it("recognizes reversed Stripe fees even when the correction row has no source key", () => {
    const old = entry("charge", 0, { origin: "stripe", kind: "income", sourceKey: "stripe:charge", reversedBy: "reverse",
      lines: [signedLine("stripe", 970), signedLine("fees", 30), signedLine("sales", -1000)] });
    const reversal = entry("reverse", 0, { origin: "system", kind: "reversal", reversalOf: old.id, lines: reverseLines(old.lines) });
    expect(summary({ entries: [old, reversal] })).toMatchObject({ revenueCents: 0, expenseCents: 0, stripeFeeCents: 0, netCents: 0 });
  });
  it("continues to count historical movements in archived accounts", () => {
    expect(summary({ entries: [entry("expense")], accounts: DEFAULT_ACCOUNTS.map(account => ({ ...account, archived: account.id === "ingredients" })) }))
      .toMatchObject({ expenseCents: 1000, accountingComplete: true });
  });
  it("bounds operational figures with the same inclusive/exclusive NY week", () => {
    const orders = [order("start"), order("last", { paidAt: period.endAt - 1, paymentStatus: "refunded" }),
      order("after", { paidAt: period.endAt }), order("before", { paidAt: period.startAt - 1 }),
      order("missing", { paidAt: null }), order("pending", { paymentStatus: "pending", totalCents: 1234 }),
      order("undated-pending", { paymentStatus: "pending", createdAt: undefined }),
      order("pending-after", { paymentStatus: "pending", createdAt: period.endAt }),
      order("cancelled", { paymentStatus: "pending", cancelledAt: now })];
    expect(summary({ orders })).toMatchObject({ paidCount: 2, pendingCents: 1234 });
  });
});

describe("incomplete accounting never becomes a profit claim", () => {
  it.each([
    ["not initialized", { config: null }],
    ["truncated reads", { readsComplete: false }],
    ["failed import", { config: { ...source().config!, complete: false, lastSyncError: "Stripe unavailable" } }],
    ["active import", { config: { ...source().config!, syncToken: "still-running" } }],
    ["not synced since close", { config: { ...source().config!, lastSyncAt: period.endAt - 1 } }],
    ["import started before close", { config: { ...source().config!, stripeReadAt: period.endAt - 1 } }],
    ["book begins midweek", { config: { ...source().config!, startDate: "2026-10-21" } }],
    ["blocking issue", { issues: [{ id: "issue", message: "Check receipt", blocking: true }] }],
    ["unreviewed invoice", { pendingInvoiceDates: ["2026-10-20"] }],
    ["unknown invoice date", { pendingInvoiceDates: [null] }],
    ["unbalanced entry", { entries: [entry("broken", 0, { lines: [signedLine("ingredients", 500), signedLine("bank", -1000)] })] }],
    ["missing reversal", { entries: [entry("orphan", 1000, { reversedBy: "missing" })] }],
  ] satisfies [string, Partial<WeeklySummarySource>][]) ("withholds the result for %s", (_name, patch) => {
    const result = summary(patch);
    expect(result.accountingComplete).toBe(false);
    expect(result.netCents).toBeNull();
    expect(result.accountingNote).toBeTruthy();
  });
  it("detects a new, changed or deleted legacy expense without adding its raw value to the ledger", () => {
    const raw = { id: "old", amountCents: 1500, date: "2026-10-20" } as Expense;
    expect(summary({ legacyExpenses: [raw] })).toMatchObject({ expenseCents: 0, netCents: null });
    const imported = entry("import", 1000, { origin: "expense", sourceKey: "expense:old" });
    expect(summary({ entries: [imported], legacyExpenses: [raw] })).toMatchObject({ expenseCents: 1000, netCents: null });
    expect(summary({ entries: [imported] })).toMatchObject({ expenseCents: 1000, netCents: null });
    expect(summary({ legacyExpenses: [{ ...raw, date: "unknown" }] })).toMatchObject({ accountingComplete: false, netCents: null });
  });
  it("flags duplicate live imports instead of pretending they are a reliable total", () => {
    const entries = [entry("one", 1000, { origin: "expense", sourceKey: "expense:old" }), entry("two", 1000, { origin: "expense", sourceKey: "expense:old" })];
    expect(summary({ entries, legacyExpenses: [{ id: "old", date: "2026-10-20", amountCents: 1000 } as Expense] }))
      .toMatchObject({ accountingComplete: false, netCents: null });
  });
  it("ignores an unreviewed invoice dated after the reported week", () => {
    expect(summary({ pendingInvoiceDates: ["2026-10-26"] })).toMatchObject({ accountingComplete: true, netCents: 0 });
  });
});

describe("weekly event identity", () => {
  it("is stable for body changes, retries and recipient casing, but distinct across recipients and weeks", () => {
    const report = summary(), key = weeklySummaryDeliveryKey(report, "Owner@Example.test ");
    expect(weeklySummaryDeliveryKey({ ...report, revenueCents: 100 } as typeof report, "owner@example.test")).toBe(key);
    expect(weeklySummaryDeliveryKey(report, "other@example.test")).not.toBe(key);
    expect(weeklySummaryDeliveryKey({ ...report, periodStart: "2026-10-26" }, "owner@example.test")).not.toBe(key);
  });
});
