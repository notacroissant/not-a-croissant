import { describe, expect, it } from "vitest";
import type Stripe from "stripe";
import { DEFAULT_ACCOUNTS, defaultLedgerConfig, entryMovement, ledgerCsv, ledgerReport, makeSimpleLines, moneyCents, orderReceivable, parseStatementCsv, reverseLines, signedLine, statementCandidates, validLedgerDate, validLines, type LedgerEntry, type StatementRow } from "../accounting";
import { projectCancellation, projectExpense, projectOrder, projectRefund, projectStripe } from "../accountingSources";
import { matchedHolds } from "../stripeHolds";
import type { Order } from "../types";
const config = { ...defaultLedgerConfig(), startDate: "2026-01-01" };
const order = (patch: Partial<Order> = {}): Order => ({ id: "order1", orderNum: "NOT-001", paymentStatus: "paid", paymentMethod: "zelle", totalCents: 6000, customerName: "Test", paidAt: Date.parse("2026-04-10T15:00:00Z"), ...patch } as Order);
const row = (id: string, kind: LedgerEntry["kind"], date: string, lines: LedgerEntry["lines"]): LedgerEntry => ({ id, kind, date, lines, origin: "manual", description: id, createdAt: 1, createdBy: "admin" });
const bt = (patch: Partial<Stripe.BalanceTransaction> = {}): Stripe.BalanceTransaction => ({ id: "txn_test", currency: "usd", amount: 6000, fee: 204, net: 5796, reporting_category: "charge", created: Date.parse("2026-04-10T15:00Z") / 1000, ...patch } as Stripe.BalanceTransaction);

describe("cash accounting and signed cents", () => {
  it("requires a corroborated external cancellation and leaves unknown dates or mixed sources for review", () => {
    const createdAt = Date.parse("2026-04-12T02:00Z");
    const o = order({ cancelledAt: createdAt, paymentStatus: "refunded", refundedCents: 6000 });
    const meta = { orderId: o.id, refunded: true, refundedCents: 6000, operationId: "1" };
    const event = { createdAt, meta };
    expect(projectCancellation(o, [event], 0, config).entry?.date).toBe("2026-04-11");
    for (const bad of [[], [{ meta }], [{ createdAt, meta: { ...meta, refunded: false } }],
      [{ createdAt, meta: { ...meta, stripeRefundId: "re_1" } }], [{ createdAt, meta: { ...meta, refundedCents: 5000 } }],
      [event, { createdAt, meta: { ...meta, operationId: "2" } }]]) {
      expect(projectCancellation(o, bad, 0, config)).toMatchObject({ entry: null, preserve: true });
    }
    expect(projectCancellation({ ...o, paidAt: null }, [event], 0, config).preserve).toBe(true);
    expect(projectCancellation(o, [event], 0, config, new Set(["1"])).preserve).toBe(true);
    expect(projectCancellation(o, [event], 6000, config)).toMatchObject({ entry: null, issues: [] });
    expect(projectCancellation({ ...o, paymentMethod: "card" }, [event], 0, config)).toMatchObject({ entry: null, issues: [] });
  });
  it("does not clear unrelated, ambiguous, fee-bearing or closed-period Stripe holds", () => {
    const make = (amount: number, charge = "ch_one", fee = 0) => {
      const p = projectStripe(bt({ amount, fee, net: amount - fee, id: "txn_" + amount,
        description: "Delaying availability of " + charge + " to 2026-04-24 due to review.",
        reporting_category: amount > 0 ? "advance" : "advance_funding" }), config);
      return { entry: p.entry!, issue: p.issues[0] };
    };
    const a = make(1000), b = make(-1000);
    expect(matchedHolds([a, b], config)).toHaveLength(1);
    for (const group of [[a], [a, b, b], [a, make(-1000, "ch_other")], [a, make(-999)], [a, make(-1000, "ch_one", 10)]])
      expect(matchedHolds(group, config)).toHaveLength(0);
    expect(matchedHolds([a, b], { ...config, closedThrough: "2026-04-30" })).toHaveLength(0);
  });
  it("does not silently turn a decimal comma into a hundredfold amount", () => { expect(moneyCents("10,50")).toBeNull(); expect(moneyCents("$1,234.56")).toBe(123456); expect(moneyCents("-0.10")).toBe(-10); expect(moneyCents("1.009")).toBeNull(); });
  it("validates real dates and balanced integer entries", () => { expect(validLedgerDate("2026-02-30")).toBe(false); expect(validLedgerDate("2024-02-29")).toBe(true); expect(validLines([signedLine("bank", 5000), signedLine("sales", -5000)], DEFAULT_ACCOUNTS)).toBe(true); expect(validLines([signedLine("bank", 5000), signedLine("sales", -4999)], DEFAULT_ACCOUNTS)).toBe(false); expect(validLines([signedLine("missing", 1), signedLine("sales", -1)], DEFAULT_ACCOUNTS)).toBe(false); });
  it("keeps loans, owner funding, opening balances and internal transfers out of income", () => {
    const entries = [row("opening", "opening", "2026-01-01", makeSimpleLines("opening", 100000, "bank", "")), row("loan", "loan", "2026-04-01", makeSimpleLines("loan", 20000, "bank", "")), row("capital", "contribution", "2026-04-01", makeSimpleLines("contribution", 5000, "bank", "")), row("transfer", "transfer", "2026-04-01", makeSimpleLines("transfer", 30000, "bank", "", "cash"))];
    const report = ledgerReport(DEFAULT_ACCOUNTS, entries, "2026-01-01", "2026-12-31"); expect(report.income).toBe(0); expect(report.expenses).toBe(0); expect(report.cashIn).toBe(25000); expect(report.cashOut).toBe(0); expect(report.assets).toBe(125000); expect(report.liabilities).toBe(20000); expect(report.equity).toBe(105000); expect(report.balanced).toBe(true);
  });
  it("separates a credit-card expense from later repayment of that card", () => {
    const entries = [row("expense", "expense", "2026-04-01", makeSimpleLines("expense", 5000, "credit-card", "ingredients")), row("repay-card", "transfer", "2026-04-02", makeSimpleLines("transfer", 5000, "bank", "", "credit-card"))];
    const r = ledgerReport(DEFAULT_ACCOUNTS, entries, "2026-04-01", "2026-04-30"); expect(r.expenses).toBe(5000); expect(r.cashOut).toBe(5000); expect(r.liabilities).toBe(0); expect(r.balanced).toBe(true);
  });
  it("reports a refund in the month it happened, not in the month of the sale", () => {
    const sale = projectOrder(order(), config).entry!, refund = projectRefund("refund", { createdAt: Date.parse("2026-05-02T16:00Z"), meta: { amountCents: 2000 } }, order(), config).entry!;
    const entries = [row("sale", "income", sale.date, sale.lines), row("refund", "refund", refund.date, refund.lines)]; expect(ledgerReport(DEFAULT_ACCOUNTS, entries, "2026-04-01", "2026-04-30").income).toBe(6000); expect(ledgerReport(DEFAULT_ACCOUNTS, entries, "2026-05-01", "2026-05-31").income).toBe(-2000); expect(ledgerReport(DEFAULT_ACCOUNTS, entries, "2026-01-01", "2026-12-31").income).toBe(4000);
  });
  it("a reversal offsets the original without deleting its trail", () => { const e = row("expense", "expense", "2026-04-01", makeSimpleLines("expense", 1234, "bank", "ingredients")); const r = ledgerReport(DEFAULT_ACCOUNTS, [e, row("reverse", "reversal", e.date, reverseLines(e.lines))], "2026-04-01", "2026-04-30"); expect(r.expenses).toBe(0); expect(r.period).toHaveLength(2); expect(r.balanced).toBe(true); });
});
describe("payment source projections", () => {
  it("books the original amount received plus explicit tips even after an order edit or cancellation", () => {
    const p = projectOrder(order({ totalCents: 4000, chargedCents: 6000, tipCents: 500, cancelledAt: 123 }), config); expect(entryMovement(p.entry!, "bank")).toBe(6500); expect(entryMovement(p.entry!, "sales")).toBe(-6000); expect(entryMovement(p.entry!, "tips")).toBe(-500);
  });
  it("does not infer receipt dates, book unpaid Zelle screenshots or count cards twice", () => { expect(projectOrder(order({ paidAt: null }), config)).toMatchObject({ entry: null, preserve: true }); expect(projectOrder(order({ paymentStatus: "pending", zelleProofUrl: "https://example.com/proof" }), config).entry).toBeNull(); for (const paymentMethod of ["card", "apple", "google"] as const) expect(projectOrder(order({ paymentMethod }), config).entry).toBeNull(); });
  it("includes gross card revenue, actual fee and net balance once", () => { const p = projectStripe(bt(), config); expect(validLines(p.entry!.lines, DEFAULT_ACCOUNTS)).toBe(true); expect(entryMovement(p.entry!, "stripe")).toBe(5796); expect(entryMovement(p.entry!, "fees")).toBe(204); expect(entryMovement(p.entry!, "sales")).toBe(-6000); });
  it("treats payouts and their failures as transfers, not sales or expenses", () => { for (const [cat, n] of [["payout", -5000], ["payout_reversal", 5000]] as const) { const p = projectStripe(bt({ reporting_category: cat, amount: n, net: n, fee: 0 }), config); expect(entryMovement(p.entry!, "bank")).toBe(-n); expect(entryMovement(p.entry!, "sales")).toBe(0); expect(validLines(p.entry!.lines, DEFAULT_ACCOUNTS)).toBe(true); } });
  it("does not classify a foreign currency or unknown Stripe adjustment as a sale", () => { expect(projectStripe(bt({ currency: "eur" }), config).preserve).toBe(true); const p = projectStripe(bt({ reporting_category: "dispute" }), config); expect(p.issues).toHaveLength(1); expect(entryMovement(p.entry!, "unassigned")).toBe(-6000); expect(entryMovement(p.entry!, "sales")).toBe(0); });
  it("separates supported Stripe tips and includes refunds of payment objects", () => { const p = projectStripe(bt({ amount: 6500, net: 6296 }), config, order({ tipCents: 500 })); expect(entryMovement(p.entry!, "tips")).toBe(-500); const r = projectStripe(bt({ reporting_category: "refund", amount: -6500, net: -6500, fee: 0 }), config); expect(entryMovement(r.entry!, "returns")).toBe(6500); });
  it("flags the unknown payment account of historical expenses", () => { const p = projectExpense({ id: "e1", amountCents: 1000, date: "2026-04-01", note: "Harina", category: "Ingredientes", createdAt: 1 }, config); expect(p.issues).toHaveLength(1); expect(entryMovement(p.entry!, "unassigned")).toBe(-1000); });
  it("counts the unpaid remainder once and never adds it to a cancelled order", () => { expect(orderReceivable(order({ paymentStatus: "paid", balanceDueCents: 2000 }))?.amountCents).toBe(2000); expect(orderReceivable(order({ paymentStatus: "pending", balanceDueCents: 2000 }))?.amountCents).toBe(6000); expect(orderReceivable(order({ cancelledAt: 1 }))).toBeNull(); });
});
describe("reconciliation and accounting export", () => {
  it("suggests equal signed amounts in the same account and nearby date only", () => {
    const r = { id: "r", accountId: "bank", date: "2026-04-10", amountCents: -1000 } as StatementRow;
    const e = row("e", "expense", "2026-04-09", makeSimpleLines("expense", 1000, "bank", "ingredients"));
    expect(statementCandidates(r, [e])).toHaveLength(1); expect(statementCandidates({ ...r, amountCents: 1000 }, [e])).toHaveLength(0); expect(statementCandidates({ ...r, accountId: "cash" }, [e])).toHaveLength(0); expect(statementCandidates(r, [{ ...e, reversedBy: "r" }])).toHaveLength(0);
  });
  it("parses quoted CSV fields and embedded lines and rejects incomplete files", () => { expect(parseStatementCsv('\uFEFFDate,Description,Amount\r\n2026-04-01,"Flour, ""white""\nmore",-10.00')).toEqual([["Date", "Description", "Amount"], ["2026-04-01", 'Flour, "white"\nmore', "-10.00"]]); expect(() => parseStatementCsv('a,b\n"unclosed')).toThrow(); });
  it("exports every debit and credit and neutralizes spreadsheet formulas", () => { const e = { ...row("e", "expense", "2026-04-01", makeSimpleLines("expense", 1234, "bank", "ingredients")), description: "  =HYPERLINK(\"bad\")" }; const csv = ledgerCsv(DEFAULT_ACCOUNTS, [e]); expect(csv).toContain("'  =HYPERLINK"); expect(csv.match(/12.34/g)).toHaveLength(2); expect(csv).toContain("Ingredientes"); expect(csv).toContain("Banco"); });
});
