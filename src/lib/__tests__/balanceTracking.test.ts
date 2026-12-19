import { describe, expect, it } from "vitest";
import { signedLine, type AccountingData, type EntryKind, type LedgerEntry } from "../accounting";
import { referenceCents, trackedBalance } from "../balanceTracking";

const date = "2026-01-10";
function row(id: string, day: string, value: number, kind: EntryKind = "transfer"): LedgerEntry {
  return { id, date: day, kind, createdAt: 1, createdBy: "test", description: id, origin: "manual",
    lines: [signedLine("bank", value), signedLine("cash", -value)] };
}
function sample(point: "start" | "end"): AccountingData {
  return {
    config: { startDate: "2026-01-01", revision: 1, closedThrough: null, bankAccount: "bank", cashAccount: "cash",
      stripeAccount: "stripe", balanceReferences: { bank: { accountId: "bank", date, point, cents: 10000, version: 1 } } },
    entries: [row("before", "2026-01-09", 500), row("initial", date, 999, "opening"), row("spent", date, -300),
      row("reverse", "2026-01-11", -500, "reversal"), row("deposit", "2026-01-11", 200), row("later", "2026-01-12", 800)],
    accounts: [], bills: [], statements: [], issues: [], complete: true,
    receivables: [{ id: "pending", customer: "sample", orderNum: "A", date, status: "pending", amountCents: 8000 }],
  };
}

describe("balance tracking", () => {
  it("uses only actual account movements through today with separate opening and closing cutoffs", () => {
    expect(trackedBalance(sample("start"), "bank", "2026-01-11")?.totals).toMatchObject({ incoming: 200, outgoing: 800, estimate: 9400 });
    expect(trackedBalance(sample("end"), "bank", "2026-01-11")?.totals?.estimate).toBe(9700);
    expect(trackedBalance(sample("end"), "bank", date)?.totals?.estimate).toBe(10000);
  });
  it("distinguishes uncounted cash from a counted zero and avoids partial or mismatched balances", () => {
    const data = sample("start");
    expect(trackedBalance(data, "cash", date)).toBeNull();
    data.config.balanceReferences!.cash = { accountId: "cash", date, point: "start", cents: 0, version: 1 };
    expect(trackedBalance(data, "cash", date)?.totals?.estimate).toBe(300);
    data.purchaseSourcesComplete = false;
    expect(trackedBalance(data, "bank", date)?.totals).toBeNull();
    data.config.bankAccount = "other";
    expect(trackedBalance(data, "bank", date)).toBeNull();
  });
  it("accepts cents with US or decimal comma input, rejecting ambiguous or invalid amounts", () => {
    for (const value of ["", "1.111", "4 5", "1$2", "-5", "NaN"]) expect(referenceCents(value, "cash")).toBeNull();
    expect(referenceCents("0", "cash")).toBe(0);
    expect(referenceCents("$1,230.46", "bank")).toBe(123046);
    expect(referenceCents("1230,46", "bank")).toBe(123046);
    expect(referenceCents("-5", "bank")).toBe(-500);
  });
});
