import type { Order } from "./types";
import { newYorkDateInput } from "./format";
import { serviceDateLabel, validServiceDate } from "./serviceSchedule";

export type AdminOrderDateField = "delivery" | "created";
export type AdminOrderDatePeriod = "all" | "today" | "tomorrow" | "week" | "day" | "range" | "undated";
export interface AdminOrderDateFilter {
  field: AdminOrderDateField;
  period: AdminOrderDatePeriod;
  from: string;
  to: string;
}
export const DEFAULT_ORDER_DATE_FILTER: AdminOrderDateFilter = { field: "delivery", period: "all", from: "", to: "" };

/** Delivery dates are calendar labels. Only received timestamps need NY conversion. */
export function adminOrderCalendarDate(order: Order, field: AdminOrderDateField): string {
  if (field === "created") return order.createdAt > 0 ? newYorkDateInput(new Date(order.createdAt)) : "";
  if (validServiceDate(order.confirmedDate)) return order.confirmedDate;
  return validServiceDate(order.pickupDate) ? order.pickupDate : "";
}

function addCalendarDays(day: string, days: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function adminOrderDateError(filter: AdminOrderDateFilter): string | null {
  if (filter.period === "day" && !validServiceDate(filter.from)) return "Elige el día que quieres consultar.";
  if (filter.period === "range") {
    if (!validServiceDate(filter.from) || !validServiceDate(filter.to)) return "Completa las fechas de inicio y fin.";
    if (filter.from > filter.to) return "La fecha final debe ser igual o posterior a la inicial.";
  }
  return null;
}

export function adminOrderDateBounds(filter: AdminOrderDateFilter, today: string): [string, string] | null {
  if (adminOrderDateError(filter)) return null;
  switch (filter.period) {
    case "today": return [today, today];
    case "tomorrow": { const day = addCalendarDays(today, 1); return [day, day]; }
    case "week": return [today, addCalendarDays(today, 6)];
    case "day": return [filter.from, filter.from];
    case "range": return [filter.from, filter.to];
    default: return null;
  }
}

export function matchesAdminOrderDate(order: Order, filter: AdminOrderDateFilter, today: string): boolean {
  if (filter.period === "all") return true;
  const day = adminOrderCalendarDate(order, filter.field);
  if (filter.period === "undated") return filter.field === "delivery" && !day;
  const bounds = adminOrderDateBounds(filter, today);
  return !!day && !!bounds && day >= bounds[0] && day <= bounds[1];
}

export function adminOrderDateSummary(filter: AdminOrderDateFilter, today: string): string {
  if (filter.period === "all") return "Todas las fechas";
  if (filter.period === "undated") return "Sin fecha de entrega o retiro";
  const bounds = adminOrderDateBounds(filter, today);
  if (!bounds) return "Fechas por completar";
  const date = serviceDateLabel(bounds[0], "es");
  return `${filter.field === "delivery" ? "Entrega o retiro" : "Entrada del pedido"}: ${date}${bounds[0] === bounds[1] ? "" : ` al ${serviceDateLabel(bounds[1], "es")}`}`;
}
