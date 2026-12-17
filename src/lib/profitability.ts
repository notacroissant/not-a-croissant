import { ledgerReport, type AccountingData } from "./accounting";
import { paymentDate } from "./paymentDate";
import { websitePayment } from "./websiteSales";
import type { Order } from "./types";

export function monthRange(month: string, today: string) {
  const [year, number] = month.split("-").map(Number);
  const previousEnd = new Date(Date.UTC(year, number - 1, 0)).toISOString().slice(0, 10);
  const previous = previousEnd.slice(0, 7);
  const current = month === today.slice(0, 7);
  const to = current ? today : new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
  const until = previous + to.slice(7);
  return {
    from: month + "-01", to,
    previousFrom: previous + "-01", previousTo: current && until < previousEnd ? until : previousEnd,
  };
}

export function monthlyResult(data: AccountingData, range: ReturnType<typeof monthRange>) {
  const entries = [...new Map(data.entries.map(entry => [entry.id, entry])).values()];
  const incomplete = !data.complete || !!data.config.lastSyncError || !data.config.lastSyncAt
    || data.issues.some(issue => issue.blocking);
  function period(from: string, to: string) {
    const report = ledgerReport(data.accounts, entries, from, to);
    const unknown = report.period.some(e => e.lines.some(l => !data.accounts.some(a => a.id === l.accountId)));
    const activity = report.balances.some(a => (a.type === "income" || a.type === "expense") && (a.debit || a.credit));
    const partial = incomplete || from < data.config.startDate || !report.balanced || unknown;
    return {
      income: report.income, expenses: report.expenses, activity, partial,
      result: activity && !partial ? report.result : null,
      categories: report.balances.filter(a => a.type === "expense" && a.movement)
        .sort((a, b) => b.movement - a.movement),
    };
  }
  return { current: period(range.from, range.to), previous: period(range.previousFrom, range.previousTo) };
}

export interface ProductSales { id: string; name: string; units: number; gross: number }
function channel(name: string) {
  return { name, count: 0, net: 0, fees: 0, estimated: 0, incomplete: false, units: new Map<string, number>() };
}

const nyDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

// Orders are a separate contribution model. Never add their proceeds or subtract
// their estimated costs from the ledger, which already records purchases and fees.
export function salesMix(orders: Order[], from: string, to: string) {
  const channels = { delivery: channel("Delivery"), pickup: channel("Pickup") };
  const products = new Map<string, ProductSales>();
  let undated = 0, excluded = 0;
  for (const order of orders) {
    if (order.paymentStatus !== "paid" || order.cancelledAt) continue;
    const paid = paymentDate(order);
    if (!paid || paid > 8640000000000000) { undated++; continue; }
    const day = nyDay.format(paid);
    if (day < from || day > to) continue;
    if (order.fulfillment !== "delivery" && order.fulfillment !== "pickup") { excluded++; continue; }
    const group = channels[order.fulfillment];
    const payment = websitePayment(order);
    group.count++;
    group.net += payment.net;
    group.fees += payment.fee;
    group.estimated += Number(payment.estimated);
    if (payment.feeUnverified || !order.items?.length || !Number.isSafeInteger(order.totalCents) || order.totalCents < 0) group.incomplete = true;
    for (const item of order.items ?? []) {
      const units = item.giftUnits ?? item.qty * (item.unit === "dozen" ? 12 : 1);
      if (!item.productId || !["unit", "dozen"].includes(item.unit) || !Number.isSafeInteger(units)
        || units <= 0 || !Number.isSafeInteger(item.lineTotalCents)) { group.incomplete = true; continue; }
      const row = products.get(item.productId) ?? { id: item.productId, name: item.name, units: 0, gross: 0 };
      row.units += units;
      row.gross += item.lineTotalCents;
      products.set(row.id, row);
      group.units.set(row.id, (group.units.get(row.id) ?? 0) + units);
    }
  }
  return { channels, products: [...products.values()].sort((a, b) => b.gross - a.gross), undated, excluded };
}

export function estimateMargins(mix: ReturnType<typeof salesMix>, costs: Map<string, number | null>,
  deliveryCost: number | null, fixed: number | null, partial: boolean) {
  const products = mix.products.map(row => {
    const cost = costs.get(row.id);
    const margin = cost != null && Number.isFinite(cost) && cost >= 0 ? row.gross - Math.round(cost * row.units) : null;
    return { ...row, margin };
  });
  const channels = Object.entries(mix.channels).map(([key, group]) => {
    const shipping = key === "delivery" ? deliveryCost : 0;
    let missing = shipping === null || shipping < 0 || group.incomplete;
    let materials = 0;
    for (const [id, units] of group.units) {
      const cost = costs.get(id);
      if (cost == null || !Number.isFinite(cost) || cost < 0) missing = true;
      else materials += units * cost;
    }
    const contribution = !group.count || missing ? null
      : group.net - group.fees - Math.round(materials) - (shipping ?? 0) * group.count;
    return { ...group, contribution };
  });
  const net = channels.reduce((sum, row) => sum + row.net, 0);
  const complete = !partial && !mix.undated && !mix.excluded && net > 0
    && channels.every(row => !row.count || row.contribution !== null);
  const contribution = complete ? channels.reduce((sum, row) => sum + (row.contribution ?? 0), 0) : null;
  // Round up to the first cent that covers fixed costs, even for large totals.
  const target = contribution !== null && contribution > 0 && fixed !== null && fixed >= 0
    && [net, fixed, contribution].every(Number.isSafeInteger)
    ? Number((BigInt(fixed) * BigInt(net) + BigInt(contribution) - BigInt(1)) / BigInt(contribution)) : null;
  return { products, channels, net, contribution, target: Number.isSafeInteger(target) ? target : null };
}
