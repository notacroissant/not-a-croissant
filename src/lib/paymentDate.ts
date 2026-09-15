import type { Order } from "./types";

/** Unknown historical dates stay unknown; creating an order is not receiving payment. */
export function paymentDate(order: Pick<Order, "paidAt">): number | null {
  return typeof order.paidAt === "number" && Number.isSafeInteger(order.paidAt) && order.paidAt > 0 ? order.paidAt : null;
}

export function newYorkDateTime(value: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(value);
  const p = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** datetime-local interpreted in the business timezone, including daylight saving. */
export function parseNewYorkDateTime(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const utc = Date.parse(`${value}:00Z`);
  if (!Number.isFinite(utc)) return null;
  let result = utc;
  for (let i = 0; i < 3; i++) result += utc - Date.parse(`${newYorkDateTime(result)}:00Z`);
  return newYorkDateTime(result) === value ? result : null;
}

export function inPaymentWindow(order: Pick<Order, "paidAt">, days: number, now: number): boolean {
  if (days === 0) return true;
  const paidAt = paymentDate(order);
  if (paidAt === null || paidAt > now) return false;
  return days === 1 ? newYorkDateTime(paidAt).slice(0, 10) === newYorkDateTime(now).slice(0, 10) : paidAt >= now - days * 86_400_000;
}

export function validPaymentDate(value: unknown, now = Date.now()): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= Date.UTC(2000, 0, 1) && value <= now + 60_000;
}
