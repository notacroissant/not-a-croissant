import type { Order } from "./types";

/** Never match only the last digits: different countries can share a suffix. */
export function normalizeWhatsappPhone(value: unknown): string | null {
  const raw = String(value ?? "").trim().replace(/^whatsapp:/, "");
  if (!/^[+\d\s().-]+$/.test(raw)) return null;
  let digits = raw.replace(/\D/g, "");
  if (raw.startsWith("00")) digits = digits.slice(2);
  else if (!raw.startsWith("+") && digits.length === 10) digits = `1${digits}`;
  else if (!raw.startsWith("+") && !(digits.length === 11 && digits.startsWith("1"))) return null;
  return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
}
export function agentDisplayName(value: unknown): string {
  const name = String(value ?? "").replace(/[\r\n*_~`]/g, " ").trim();
  return !name || name.includes("@") ? "Equipo NOT" : name.slice(0, 60);
}
export function signedWhatsappBody(body: string, name: unknown, sign: boolean) {
  return sign ? `${body.trim()}\n\n— ${agentDisplayName(name)} · NOT` : body.trim();
}
export function inboxOrderHref(order: Pick<Order, "id" | "customerPhone">) {
  const params = new URLSearchParams({ s: "whatsapp", order: order.id });
  const phone = normalizeWhatsappPhone(order.customerPhone);
  if (phone) params.set("phone", phone);
  return `/app/admin?${params}`;
}
export function matchingWhatsappOrders(orders: Order[], phone: string): Order[] {
  const normalized = normalizeWhatsappPhone(phone);
  return normalized ? orders.filter(o => normalizeWhatsappPhone(o.customerPhone) === normalized) : [];
}
export function whatsappOrderSummary(order: Order, locale: "es" | "en") {
  const en = locale === "en";
  const date = order.confirmedDate;
  const formatted = date ? new Intl.DateTimeFormat(en ? "en-US" : "es-US", { dateStyle: "long", timeZone: "America/New_York" }).format(new Date(`${date}T12:00:00-04:00`)) : null;
  const paid = order.paymentStatus === "paid" && !(order.balanceDueCents && order.balanceDueCents > 0);
  return [
    `${en ? "Your NOT order" : "Tu pedido de NOT"} ${order.orderNum}`,
    ...(order.cancelledAt ? [en ? "CANCELLED" : "CANCELADO"] : []),
    ...order.items.map(i => `${i.qty} ${i.unit === "dozen" ? (en ? "dozen" : "docena(s)") : (en ? "unit(s)" : "unidad(es)")} × ${i.name}`),
    `${en ? "Total" : "Total"}: $${(order.totalCents / 100).toFixed(2)}`,
    formatted ? `${en ? "Confirmed date" : "Fecha confirmada"}: ${formatted}` : (en ? "Date pending confirmation." : "Fecha pendiente de confirmar."),
    `${en ? "Payment" : "Pago"}: ${paid ? (en ? "paid" : "pagado") : order.paymentStatus === "refunded" ? (en ? "refunded" : "reembolsado") : (en ? "pending confirmation" : "pendiente de confirmar")}`,
  ].join("\n");
}
