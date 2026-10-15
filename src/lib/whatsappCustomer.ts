import type { Order } from "./types";
import { normalizeWhatsappPhone } from "./whatsappWorkspace";

export type WhatsappCustomerOrder = Pick<Order, "id" | "orderNum" | "userId" | "customerName" | "customerEmail" | "customerPhone" | "items" | "createdAt" | "totalCents" | "balanceDueCents" | "status" | "paymentStatus" | "paymentMethod" | "cancelledAt" | "confirmedDate" | "pickupDate" | "fulfillment" | "timeSlot" | "confirmedTimeSlot" | "locale">;
export interface WhatsappCustomerCandidate {
  key: string;
  name: string;
  email: string;
  phone: string;
  kind: "account" | "guest" | "manual" | "order";
}
export interface WhatsappCustomerContext {
  phone: string;
  candidates: WhatsappCustomerCandidate[];
  selectedKey: string | null;
  selection: "automatic" | "confirmed" | "linked_order" | "none";
  linkedOrder?: { id: string; orderNum: string };
  profile: (WhatsappCustomerCandidate & { note: string; badges: string[]; locale: "es" | "en" | null; since: number | null; deleted: boolean }) | null;
  orders: WhatsappCustomerOrder[];
  summary: { count: number; active: number; dueCents: number };
  limited: boolean;
}

/** Indexed equality lookups for older records; never use a number suffix. */
export function whatsappPhoneLookupValues(value: unknown): string[] {
  const phone = normalizeWhatsappPhone(value);
  if (!phone) return [];
  const digits = phone.slice(1), values = new Set([phone, `00${digits}`]);
  if (digits.length === 11 && digits.startsWith("1")) {
    const n = digits.slice(1), a = n.slice(0, 3), b = n.slice(3, 6), c = n.slice(6);
    for (const local of [n, `${a}-${b}-${c}`, `${a} ${b} ${c}`, `(${a}) ${b}-${c}`, `(${a})${b}-${c}`, `${a}.${b}.${c}`]) {
      values.add(local); values.add(`+1 ${local}`); values.add(`1 ${local}`);
    }
    values.add(digits); values.add(`+1${n}`);
  } else {
    // Common international spacing. Arbitrary legacy formatting is also found
    // through server-validated order hints from the existing admin order feed.
    for (const countryLength of [1, 2, 3]) {
      const country = digits.slice(0, countryLength), local = digits.slice(countryLength);
      values.add(`+${country} ${local}`);
      values.add(`+${country} ${local.match(/.{1,3}/g)?.join(" ")}`);
      values.add(`+${country} ${local.match(/.{1,2}/g)?.join(" ")}`);
    }
  }
  return [...values].filter(v => normalizeWhatsappPhone(v) === phone).slice(0, 30);
}

export function whatsappOrderDue(order: WhatsappCustomerOrder): number {
  if (order.cancelledAt || order.paymentStatus === "refunded") return 0;
  const amount = order.paymentStatus === "paid" ? order.balanceDueCents : order.totalCents;
  return typeof amount === "number" && Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
}
export const whatsappOrderActive = (order: WhatsappCustomerOrder) => !order.cancelledAt && order.paymentStatus !== "refunded" && order.status < 4;
export function whatsappCustomerSummary(orders: WhatsappCustomerOrder[]) {
  return orders.reduce((sum, order) => ({ count: sum.count + 1, active: sum.active + Number(whatsappOrderActive(order)), dueCents: sum.dueCents + whatsappOrderDue(order) }), { count: 0, active: 0, dueCents: 0 });
}
