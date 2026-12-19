import { entryMovement, moneyCents, validLedgerDate, type AccountingData, type TrackedBalance } from "./accounting";

// Keep an uncounted cash drawer distinct from a verified zero.
export function referenceCents(value: string, key: TrackedBalance) {
  const text = value.trim().replace(/^\$\s*/, "");
  if (/[\s$]/.test(text)) return null;
  const cents = moneyCents(/^-?\d+,\d{1,2}$/.test(text) ? text.replace(",", ".") : text);
  return cents === null || (key === "cash" && cents < 0) ? null : cents;
}

export function trackedBalance(data: AccountingData, key: TrackedBalance, today: string) {
  const ref = data.config.balanceReferences?.[key];
  const account = key === "bank" ? data.config.bankAccount : data.config.cashAccount;
  if (!ref || ref.accountId !== account || !validLedgerDate(ref.date) || ref.date > today || ref.date < data.config.startDate ||
      !Number.isSafeInteger(ref.cents) || (ref.point !== "start" && ref.point !== "end")) return null;
  if (data.purchaseSourcesComplete === false) return { ref, totals: null };
  let incoming = 0, outgoing = 0;
  const rows = [];
  for (const entry of data.entries) {
    if (entry.kind === "opening" || entry.date > today || entry.date < ref.date ||
        (entry.date === ref.date && ref.point === "end")) continue;
    // Reversals are signed entries on their own date, even across the cutoff.
    const value = entryMovement(entry, account);
    if (!value) continue;
    if (value > 0) incoming += value;
    else outgoing -= value;
    rows.push({ id: entry.id, date: entry.date, description: entry.description, value });
  }
  return { ref, totals: { incoming, outgoing, rows, estimate: ref.cents + incoming - outgoing } };
}
