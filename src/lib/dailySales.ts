import { newYorkDateStart } from "./format";
import { isTestOrder, kitchenDate } from "./kitchen";
import { paymentDate } from "./paymentDate";
import { porCobrar } from "./porCobrar";
import type { Order } from "./types";
import { hasRecordedPayment, websitePayment } from "./websiteSales";

/** Same payment basis as Ventas. Use calendar boundaries in NY and two
 * consecutive rolling 7-day windows so the boundary payment counts once. */
export function dailySales(orders: Order[], now: number) {
  const today = kitchenDate(new Date(now));
  const start = newYorkDateStart(today)!;
  const monthStart = newYorkDateStart(today.slice(0, 8) + "01")!;
  const week = 7 * 86400000;
  const real = orders.filter(order => !isTestOrder(order, order.adminNote || ""));
  let day = 0, month = 0, lastSeven = 0, priorSeven = 0, undated = 0;
  for (const order of real) {
    if (!hasRecordedPayment(order)) continue;
    const at = paymentDate(order);
    if (at === null) { undated++; continue; }
    if (at > now) continue;
    const net = websitePayment(order).net;
    if (at >= start) day += net;
    if (at >= monthStart) month += net;
    if (at >= now - week) lastSeven += net;
    else if (at >= now - 2 * week) priorSeven += net;
  }
  return { day, month, lastSeven, priorSeven, undated, due: porCobrar(real).totalCents };
}
