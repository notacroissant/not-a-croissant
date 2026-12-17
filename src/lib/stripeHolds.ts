import { entryMovement, validLedgerDate, type LedgerConfig, type LedgerIssue } from "./accounting";
import type { SourceEntry } from "./accountingSources";

export interface HoldCandidate { entry: SourceEntry; issue: LedgerIssue }

// Only pair Stripe's two sides of the same availability delay. Other advances,
// fees, disputes and equal amounts on different charges still require review.
export function matchedHolds(rows: HoldCandidate[], config: LedgerConfig) {
  const groups = new Map<string, HoldCandidate[]>();
  const pairs: HoldCandidate[][] = [];
  for (const row of rows) {
    const { entry: e, issue } = row;
    if (e.origin !== "stripe" || e.kind !== "transfer" || !e.reference?.startsWith("txn_") ||
        e.sourceKey !== "stripe:" + e.reference || issue.sourceKey !== e.sourceKey ||
        e.date < config.startDate || (config.closedThrough && e.date <= config.closedThrough)) continue;
    const delay = /^Delaying availability of (ch_[a-zA-Z0-9]+) to (\d{4}-\d{2}-\d{2}) due to /.exec(e.description);
    if (!delay || !validLedgerDate(delay[2]) || delay[2] <= e.date) continue;
    const key = e.date + "|" + e.description;
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    if (group.length !== 2 || group[0].entry.sourceKey === group[1].entry.sourceKey) continue;
    const amount = entryMovement(group[0].entry, config.stripeAccount);
    if (!amount || amount !== -entryMovement(group[1].entry, config.stripeAccount)) continue;
    if (group.every(({ entry, issue }) => {
      const net = entryMovement(entry, config.stripeAccount);
      const category = net > 0 ? "advance" : "advance_funding";
      return entry.lines.length === 2 && entryMovement(entry, "unassigned") === -net &&
        issue.message.startsWith(`Stripe ${entry.reference} (${category}): clasifica la contrapartida`);
    })) pairs.push(group);
  }
  return pairs;
}
