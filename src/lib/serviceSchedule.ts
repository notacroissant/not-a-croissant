/** Service dates are New York calendar dates; no device timezone conversion. */
export type TimeSlot = "morning" | "midday";
export type SlotFilter = "all" | TimeSlot | "unassigned";
export interface DeliverySchedule { deliveryDays: number[]; deliveryExceptions: Record<string, boolean> }
export const TIME_SLOTS: TimeSlot[] = ["morning", "midday"];
export function isTimeSlot(value: unknown): value is TimeSlot { return value === "morning" || value === "midday"; }
export function validServiceDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function effectiveTimeSlot(order: { timeSlot?: unknown; confirmedTimeSlot?: unknown }): TimeSlot | null {
  return isTimeSlot(order.confirmedTimeSlot) ? order.confirmedTimeSlot : isTimeSlot(order.timeSlot) ? order.timeSlot : null;
}
export function timeSlotLabel(slot: unknown, locale: "es" | "en" = "es"): string {
  return locale === "en" ? slot === "morning" ? "Morning" : slot === "midday" ? "Midday" : "To be arranged"
    : slot === "morning" ? "Por la mañana" : slot === "midday" ? "Al mediodía" : "Sin franja · a coordinar";
}

/** A service date is a calendar day, never a timestamp in the device timezone. */
export function serviceDateLabel(date: string, locale: "es" | "en"): string {
  if (!validServiceDate(date)) return date;
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-US", {
    year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}
export function matchesSlot(slot: unknown, filter: SlotFilter): boolean {
  return filter === "all" || (filter === "unassigned" ? !isTimeSlot(slot) : slot === filter);
}
export function slotRank(slot: unknown): number { return slot === "morning" ? 0 : slot === "midday" ? 1 : 2; }
export function deliverySchedule(raw: Partial<Record<keyof DeliverySchedule, unknown>> = {}): DeliverySchedule {
  const deliveryDays = Array.isArray(raw.deliveryDays)
    ? [...new Set(raw.deliveryDays.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 6))].sort()
    : [0, 6];
  const deliveryExceptions: Record<string, boolean> = {};
  if (raw.deliveryExceptions && typeof raw.deliveryExceptions === "object" && !Array.isArray(raw.deliveryExceptions)) {
    for (const [date, open] of Object.entries(raw.deliveryExceptions).slice(0, 100)) {
      if (validServiceDate(date) && typeof open === "boolean") deliveryExceptions[date] = open;
    }
  }
  // Thanksgiving 2026: one explicit holiday delivery day, not every Thursday.
  // An admin-saved false exception remains authoritative and can close the date.
  if (!Object.hasOwn(deliveryExceptions, "2026-11-26")) deliveryExceptions["2026-11-26"] = true;
  return { deliveryDays, deliveryExceptions };
}
export function isDeliveryDate(date: string, schedule: DeliverySchedule): boolean {
  if (!validServiceDate(date)) return false;
  if (Object.hasOwn(schedule.deliveryExceptions, date)) return schedule.deliveryExceptions[date];
  return schedule.deliveryDays.includes(new Date(date + "T12:00:00Z").getUTCDay());
}
/** A weekly reservation stays within its batch week; never invent an exception. */
export function weeklyServiceDate(batchDate: string, fulfillment: string, raw: Record<string, unknown>, isEligible: (date: string) => boolean = () => true): string | null {
  if (!validServiceDate(batchDate)) return null;
  const blocked = Array.isArray(raw.blockedDates) ? raw.blockedDates : [];
  const schedule = deliverySchedule(raw);
  const start = new Date(batchDate + "T12:00:00Z");
  for (let offset = 0; offset < (fulfillment === "delivery" ? 7 : 1); offset++) {
    const date = new Date(start.getTime() + offset * 86400000).toISOString().slice(0, 10);
    if (!blocked.includes(date) && (fulfillment !== "delivery" || isDeliveryDate(date, schedule)) && isEligible(date)) return date;
  }
  return null;
}
export function deliveryDateWarning(date: string, fulfillment: string, schedule: DeliverySchedule, locale: "es" | "en" = "es"): string | null {
  if (!date || fulfillment !== "delivery" || isDeliveryDate(date, schedule)) return null;
  return locale === "en" ? "Delivery is not available on that date. Choose an available delivery date or pickup."
    : "No hay reparto para esa fecha. Elige un día habilitado para delivery o selecciona retiro.";
}
export function deliveryDaysLabel(schedule: DeliverySchedule, locale: "es" | "en" = "es"): string {
  const days = locale === "en" ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    : ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  return [...schedule.deliveryDays].sort((a, b) => (a || 7) - (b || 7)).map(d => days[d]).join(" · ") || (locale === "en" ? "By exception only" : "Solo fechas excepcionales");
}
/** Bad configuration must never silently turn into a different calendar. */
export function schedulePatchError(raw: Partial<Record<keyof DeliverySchedule, unknown>>): string | null {
  if (raw.deliveryDays !== undefined && (!Array.isArray(raw.deliveryDays) || raw.deliveryDays.length > 7 || raw.deliveryDays.some(n => !Number.isInteger(n) || n < 0 || n > 6))) return "Revisa los días de reparto.";
  if (raw.deliveryExceptions !== undefined && (!raw.deliveryExceptions || typeof raw.deliveryExceptions !== "object" || Array.isArray(raw.deliveryExceptions)
    || Object.keys(raw.deliveryExceptions).length > 100 || Object.entries(raw.deliveryExceptions).some(([date, open]) => !validServiceDate(date) || typeof open !== "boolean"))) return "Revisa las fechas excepcionales de reparto.";
  return null;
}

