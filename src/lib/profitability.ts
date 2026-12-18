import type { TierCost } from "./productCosts";
import { ledgerReport, type AccountingData } from "./accounting";
import { newYorkDateTime, paymentDate } from "./paymentDate";
import { websitePayment } from "./websiteSales";
import type { Order } from "./types";
import { adminPaymentSummary } from "./adminOrderAttention";
import { operationalOrder } from "./adminWorkQueues";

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
  const blocking = data.issues.filter(issue => issue.blocking);
  const { lastSyncAt, lastSyncError, startDate } = data.config;
  const syncedThrough = lastSyncAt ? newYorkDateTime(lastSyncAt).slice(0, 10) : null;
  function period(from: string, to: string) {
    const report = ledgerReport(data.accounts, entries, from, to);
    const unknown = report.period.some(e => e.lines.some(l => !data.accounts.some(a => a.id === l.accountId)));
    const activity = report.balances.some(a => (a.type === "income" || a.type === "expense") && (a.debit || a.credit));
    const reasons: string[] = [];
    if (from < startDate) reasons.push(`El libro comienza el ${startDate.split("-").reverse().join("/")}. Este mes no está cubierto por completo.`);
    if (lastSyncError) reasons.push(lastSyncError);
    else if (!syncedThrough) reasons.push("Falta importar los cobros y gastos. En Gastos, pulsa «Importar registros anteriores».");
    else if (!data.complete) reasons.push("La lectura del libro está incompleta. Revisa la importación en Gastos.");
    else if (syncedThrough < to) reasons.push("La última sincronización es anterior al fin del período. Actualiza los cobros en el libro.");
    if (!report.balanced || unknown) reasons.push("Revisa los asientos y sus cuentas. El libro no cuadra o contiene cuentas sin identificar.");
    const partial = reasons.length > 0 || blocking.length > 0;
    return {
      income: report.income, expenses: report.expenses, activity, partial, reasons, blocking,
      result: activity && !partial ? report.result : null,
      // The recorded difference is useful even while reconciliation is pending.
      // Never show it for truncated, stale or unbalanced data.
      recordedDifference: activity && blocking.length > 0 && !reasons.length ? report.result : null,
      feesOnly: report.expenses > 0 && report.balances.filter(a => a.type === "expense" && a.movement).every(a => a.id === "fees"),
      categories: report.balances.filter(a => a.type === "expense" && a.movement)
        .sort((a, b) => b.movement - a.movement),
    };
  }
  return { current: period(range.from, range.to), previous: period(range.previousFrom, range.previousTo) };
}

/** Live orders across all dates. Keep these balances out of monthly proceeds. */
export function outstandingOrders(orders: Order[]) {
  const rows = orders.filter(operationalOrder).flatMap(order => {
    const { dueCents } = adminPaymentSummary(order);
    if (!Number.isSafeInteger(dueCents) || dueCents <= 0) return [];
    return [{ id: order.id, number: order.orderNum, customer: order.customerName, delivered: order.status === 4, dueCents }];
  }).sort((a, b) => Number(b.delivered) - Number(a.delivered));
  const total = rows.reduce((sum, row) => sum + row.dueCents, 0);
  const delivered = rows.filter(row => row.delivered);
  return { rows, total, deliveredCount: delivered.length, deliveredTotal: delivered.reduce((sum, row) => sum + row.dueCents, 0) };
}

type ProductAmount = { units: number; gross: number };
export interface ProductSales extends ProductAmount { id: string; name: string; wholesale: ProductAmount; retail: ProductAmount }
function channel(name: string) {
  return { name, count: 0, deliveries: 0, net: 0, fees: 0, estimated: 0, feeUnknown: false, incomplete: false, wholesale: new Map<string, number>(), retail: new Map<string, number>() };
}

const nyDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" });

// Orders are a separate contribution model. Never add their proceeds or subtract
// their estimated costs from the ledger, which already records purchases and fees.
export function salesMix(orders: Order[], from: string, to: string) {
  const channels = { delivery: channel("Delivery"), pickup: channel("Pickup") };
  const customers = { wholesale: channel("Mayoristas"), retail: channel("Particulares") };
  const products = new Map<string, ProductSales>();
  const undatedOrders: Pick<Order, "id" | "orderNum">[] = [];
  let excluded = 0;
  for (const order of orders) {
    if (order.paymentStatus !== "paid" || order.cancelledAt) continue;
    const paid = paymentDate(order);
    if (!paid || paid > 8640000000000000) {
      undatedOrders.push({ id: order.id, orderNum: order.orderNum });
      continue;
    }
    const day = nyDay.format(paid);
    if (day < from || day > to) continue;
    if (order.fulfillment !== "delivery" && order.fulfillment !== "pickup") { excluded++; continue; }
    // Use the price tier at the time of sale, even if the customer changed later.
    const groups = [channels[order.fulfillment], order.wholesale ? customers.wholesale : customers.retail];
    const payment = websitePayment(order);
    for (const group of groups) {
      group.count++;
      if (order.fulfillment === "delivery") group.deliveries++;
      group.net += payment.net;
      group.fees += payment.fee;
      group.estimated += Number(payment.estimated);
      if (payment.feeUnverified) group.feeUnknown = true;
      if (!order.items?.length || !Number.isSafeInteger(order.totalCents) || order.totalCents < 0) group.incomplete = true;
    }
    for (const item of order.items ?? []) {
      const units = item.giftUnits ?? item.qty * (item.unit === "dozen" ? 12 : 1);
      if (!item.productId || !["unit", "dozen"].includes(item.unit) || !Number.isSafeInteger(units)
        || units <= 0 || !Number.isSafeInteger(item.lineTotalCents)) {
        for (const group of groups) group.incomplete = true;
        continue;
      }
      const row = products.get(item.productId) ?? { id: item.productId, name: item.name, units: 0, gross: 0,
        wholesale: { units: 0, gross: 0 }, retail: { units: 0, gross: 0 } };
      const tier = order.wholesale ? row.wholesale : row.retail;
      tier.units += units;
      tier.gross += item.lineTotalCents;
      row.units += units;
      row.gross += item.lineTotalCents;
      products.set(row.id, row);
      for (const group of groups) {
        const amounts = order.wholesale ? group.wholesale : group.retail;
        amounts.set(row.id, (amounts.get(row.id) ?? 0) + units);
      }
    }
  }
  return { channels, customers, products: [...products.values()].sort((a, b) => b.gross - a.gross), undated: undatedOrders.length, undatedOrders, excluded };
}

export function estimateMargins(mix: ReturnType<typeof salesMix>, costs: ReadonlyMap<string, number | null | TierCost>,
  deliveryCost: number | null, fixed: number | null, partial: boolean) {
  const totals = new Map<ReturnType<typeof channel>, number | null>();
  function allocate(group: ReturnType<typeof channel>, cents: number | null) {
    const prior = totals.get(group);
    totals.set(group, prior === null || cents === null ? null : (prior ?? 0) + cents);
  }
  const products = mix.products.map(row => {
    const cost = costs.get(row.id);
    let fraction = 0;
    const tiers = (["wholesale", "retail"] as const).filter(key => row[key].units).map(key => {
      const { units, gross } = row[key];
      const price = cost && typeof cost === "object" ? cost[key] : cost;
      const valid = price != null && Number.isFinite(price) && price >= 0 && Number.isSafeInteger(Math.round(price * units));
      const raw = valid ? price * units + fraction : 0;
      const total = valid ? Math.round(raw) : null;
      fraction = raw - (total ?? 0);
      // Allocate rounding once, so delivery + pickup and wholesale + retail reconcile.
      const sent = mix.channels.delivery[key].get(row.id) ?? 0;
      const delivery = total === null ? null : Math.round(total * sent / units);
      if (sent) allocate(mix.channels.delivery, delivery);
      if (sent < units) allocate(mix.channels.pickup, total === null ? null : total - delivery!);
      allocate(mix.customers[key], total);
      return { name: key === "wholesale" ? "Mayorista" : "Particular", units, gross, margin: total === null ? null : gross - total };
    });
    const margin = tiers.some(t => t.margin === null) ? null : tiers.reduce((s, t) => s + t.margin!, 0);
    return { ...row, margin, tiers };
  });
  function summarize(group: ReturnType<typeof channel>) {
    const shipping = group.deliveries ? deliveryCost : 0;
    const materials = group.incomplete ? null : totals.get(group);
    const contribution = !group.count || group.feeUnknown || materials == null || shipping === null || shipping < 0 ? null
      : group.net - group.fees - materials - Math.round(shipping * group.deliveries);
    return { ...group, materials, contribution };
  }
  const channels = Object.values(mix.channels).map(summarize);
  const customers = Object.values(mix.customers).map(summarize);
  const net = channels.reduce((sum, row) => sum + row.net, 0);
  const complete = !partial && !mix.undated && !mix.excluded && net > 0
    && channels.every(row => !row.count || row.contribution !== null);
  const contribution = complete ? channels.reduce((sum, row) => sum + (row.contribution ?? 0), 0) : null;
  // Round up to the first cent that covers fixed costs, even for large totals.
  const target = contribution !== null && contribution > 0 && fixed !== null && fixed >= 0
    && [net, fixed, contribution].every(Number.isSafeInteger)
    ? Number((BigInt(fixed) * BigInt(net) + BigInt(contribution) - BigInt(1)) / BigInt(contribution)) : null;
  const materials = channels.some(c => c.count && c.materials == null) || !products.length
    ? null : channels.reduce((s, c) => s + (c.materials ?? 0), 0);
  return { products, channels, customers, net, materials, contribution, target: Number.isSafeInteger(target) ? target : null };
}

// A consumption estimate is independent of cash purchases. Only use ledger amounts
// when receipts match, and keep unresolved periods visibly provisional.
export function periodEstimate(estimate: ReturnType<typeof estimateMargins>, period: {
  reasons: string[]; activity: boolean; income: number; categories: { id: string; movement: number }[];
},
  delivery: number | null, additional: number | null, partial: boolean) {
  const matched = !partial && !period.reasons.length && period.activity && period.income === estimate.net;
  const recordedFees = matched ? period.categories.find(c => c.id === "fees")?.movement : undefined;
  const fees = recordedFees ?? (estimate.channels.some(c => c.feeUnknown || c.incomplete) ? null : estimate.channels.reduce((s, c) => s + c.fees, 0));
  const other = matched ? period.categories.filter(c => !["ingredients","packaging","fees","delivery"].includes(c.id))
    .reduce((s, c) => s + c.movement, 0) : 0;
  const deliveries = estimate.channels[0].deliveries;
  const recordedDelivery = matched ? period.categories.find(c => c.id === "delivery")?.movement : undefined;
  const shipping = recordedDelivery ?? (!deliveries ? 0 : delivery === null ? null : Math.round(delivery * deliveries));
  const remaining = estimate.materials === null || fees === null || shipping === null || additional === null
    ? null : estimate.net - estimate.materials - fees - shipping - other - additional;
  return { fees, other, shipping, matched, deliveries, remaining, bookFees: recordedFees !== undefined, bookDelivery: recordedDelivery !== undefined };
}
