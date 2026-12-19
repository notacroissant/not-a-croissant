import { isManualKey, contactKeyOf } from "./customerKey";
import type { AdminCustomer } from "./adminCustomers";
import { UNKNOWN_CUSTOMER_KEY } from "./userDelete";
import { paymentDate } from "./paymentDate";
import { nyDay } from "./paymentTerms";
import { websitePayment } from "./websiteSales";

export type Segment = "all" | "retail" | "wholesale";
export const bands = ["0–29", "30–59", "60–89", "90+", "Sin fecha"] as const;
const daysBetween = (first: string, last: string) => (Date.parse(last) - Date.parse(first)) / 86400000;

// Use the same identity grouping as the directory, but never infer repeat
// business from the shared anonymous key or a name-only manual contact.
export function purchaseStats(customer: AdminCustomer, segment: Segment, today: string) {
  if (customer.deletedAt || customer.key === UNKNOWN_CUSTOMER_KEY) return null;
  const purchases = new Map<string, string | null>();
  const seen = new Set<string>();
  let net = 0;
  for (const order of customer.orders) {
    if (seen.has(order.id) || order.cancelledAt || order.paymentStatus !== "paid") continue;
    if (segment !== "all" && !!order.wholesale !== (segment === "wholesale")) continue;
    if (isManualKey(customer.key) && !contactKeyOf({ customerEmail: order.customerEmail, customerPhone: order.customerPhone })) continue;
    const paid = websitePayment(order).net;
    if (paid <= 0) continue;
    seen.add(order.id);
    // One prepaid sale can be allocated across many delivery orders.
    const id = order.prepaidPlan?.id ? "plan:" + order.prepaidPlan.id : "order:" + order.id;
    const at = paymentDate(order.prepaidPlan ?? order);
    const date = at && at <= 8640000000000000 ? nyDay(at) : null;
    const day = date && date <= today ? date : null;
    purchases.set(id, purchases.has(id) && purchases.get(id) !== day ? null : day);
    net += paid;
  }
  const count = purchases.size;
  if (!count) return null;
  const dates = [...purchases.values()].filter((d): d is string => !!d).sort();
  const last = dates.length === count ? dates[count - 1] : null;
  const days = last ? daysBetween(last, today) : null;
  const band = bands[days === null ? 4 : days < 30 ? 0 : days < 60 ? 1 : days < 90 ? 2 : 3];
  const span = last && count > 1 ? daysBetween(dates[0], last) : null;
  return { customer, count, net, ticket: Math.round(net / count), last, days, band, span,
    interval: span === null ? null : span / (count - 1) };
}

export function repeatSummary(customers: AdminCustomer[], segment: Segment, today: string) {
  const rows = customers.flatMap(c => {
    const stats = purchaseStats(c, segment, today);
    return stats ? [stats] : [];
  });
  let count = 0, net = 0, repeat = 0, days = 0, gaps = 0;
  for (const row of rows) {
    count += row.count;
    net += row.net;
    if (row.count > 1) repeat++;
    if (row.span !== null) {
      days += row.span;
      gaps += row.count - 1;
    }
  }
  return { rows, count, repeat, rate: rows.length ? repeat / rows.length : null,
    ticket: count ? Math.round(net / count) : null, interval: gaps ? days / gaps : null };
}
