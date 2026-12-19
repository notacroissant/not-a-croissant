import { MIN_LEAD_HOURS } from "./catalog";
import { newYorkDateTime, parseNewYorkDateTime } from "./paymentDate";

/** Service dates are New York calendar dates; no device timezone conversion. */
export type TimeSlot = "morning" | "midday";
export type SlotFilter = "all" | TimeSlot | "unassigned";
export interface DeliverySchedule {
  deliveryDays: number[];
  deliveryExceptions: Record<string, boolean>;
  deliveryWindowStart: string;
  deliveryWindowEnd: string;
}
export const DEFAULT_DELIVERY_WINDOW = { deliveryWindowStart: "09:00", deliveryWindowEnd: "11:00" } as const;
type DeliveryCalendar = Pick<DeliverySchedule, "deliveryDays" | "deliveryExceptions">;
type ScheduleInput = Partial<Record<keyof DeliverySchedule, unknown>>;
const SERVICE_LEAD_MS = MIN_LEAD_HOURS * 60 * 60 * 1000;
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
export function serviceDateLabel(
  date: string,
  locale: "es" | "en",
  style: "standard" | "weekday" | "compactWeekday" = "standard",
): string {
  if (!validServiceDate(date)) return date;
  return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-US", {
    weekday: style === "standard" ? undefined : "long",
    year: style === "compactWeekday" ? undefined : "numeric",
    month: style === "compactWeekday" ? "short" : "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}
export function matchesSlot(slot: unknown, filter: SlotFilter): boolean {
  return filter === "all" || (filter === "unassigned" ? !isTimeSlot(slot) : slot === filter);
}
export function slotRank(slot: unknown): number { return slot === "morning" ? 0 : slot === "midday" ? 1 : 2; }
export function deliverySchedule(raw: ScheduleInput = {}): DeliverySchedule {
  const deliveryDays = Array.isArray(raw.deliveryDays)
    ? [...new Set(raw.deliveryDays.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 6))].sort()
    : [0, 6];
  const deliveryExceptions: Record<string, boolean> = {};
  if (raw.deliveryExceptions && typeof raw.deliveryExceptions === "object" && !Array.isArray(raw.deliveryExceptions)) {
    for (const [date, open] of Object.entries(raw.deliveryExceptions).slice(0, 100)) {
      if (validServiceDate(date) && typeof open === "boolean") deliveryExceptions[date] = open;
    }
  }
  const deliveryWindowStart = raw.deliveryWindowStart ?? DEFAULT_DELIVERY_WINDOW.deliveryWindowStart;
  const deliveryWindowEnd = raw.deliveryWindowEnd ?? DEFAULT_DELIVERY_WINDOW.deliveryWindowEnd;
  const window = validWindow(deliveryWindowStart, deliveryWindowEnd)
    ? { deliveryWindowStart: deliveryWindowStart as string, deliveryWindowEnd: deliveryWindowEnd as string }
    : DEFAULT_DELIVERY_WINDOW;
  return { deliveryDays, deliveryExceptions, ...window };
}
export function isDeliveryDate(date: string, schedule: DeliveryCalendar): boolean {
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
export function deliveryDateWarning(date: string, fulfillment: string, schedule: DeliveryCalendar, locale: "es" | "en" = "es"): string | null {
  if (!date || fulfillment !== "delivery" || isDeliveryDate(date, schedule)) return null;
  return locale === "en" ? "Delivery is not available on that date. Choose an available delivery date or pickup."
    : "No hay reparto para esa fecha. Elige un día habilitado para delivery o selecciona retiro.";
}
export function deliveryDaysLabel(schedule: DeliveryCalendar, locale: "es" | "en" = "es"): string {
  const days = locale === "en" ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    : ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  return [...schedule.deliveryDays].sort((a, b) => (a || 7) - (b || 7)).map(d => days[d]).join(" · ") || (locale === "en" ? "By exception only" : "Solo fechas excepcionales");
}
/** Bad configuration must never silently turn into a different calendar. */
export function schedulePatchError(raw: ScheduleInput): string | null {
  if (raw.deliveryDays !== undefined && (!Array.isArray(raw.deliveryDays) || raw.deliveryDays.length > 7 || raw.deliveryDays.some(n => !Number.isInteger(n) || n < 0 || n > 6))) return "Revisa los días de reparto.";
  if (raw.deliveryExceptions !== undefined && (!raw.deliveryExceptions || typeof raw.deliveryExceptions !== "object" || Array.isArray(raw.deliveryExceptions)
    || Object.keys(raw.deliveryExceptions).length > 100 || Object.entries(raw.deliveryExceptions).some(([date, open]) => !validServiceDate(date) || typeof open !== "boolean"))) return "Revisa las fechas excepcionales de reparto.";
  // Save the pair together, so a partial request cannot produce an overnight or
  // inverted window after merging with an independently changed configuration.
  if ((raw.deliveryWindowStart !== undefined || raw.deliveryWindowEnd !== undefined)
    && !validWindow(raw.deliveryWindowStart, raw.deliveryWindowEnd)) return "Revisa la franja de reparto: indica una hora de inicio y una hora de fin posterior del mismo día.";
  return null;
}

function validWindow(start: unknown, end: unknown): boolean {
  const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  return typeof start === "string" && typeof end === "string" && time.test(start) && time.test(end) && start < end;
}

function clockLabel(time: string, locale: "es" | "en"): string {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${locale === "en" ? hour < 12 ? "AM" : "PM" : hour < 12 ? "a. m." : "p. m."}`;
}

/** Config or an order's saved window can be used without changing old promises. */
export function deliveryWindowLabel(config: ScheduleInput = {}, locale: "es" | "en" = "es"): string {
  const schedule = deliverySchedule(config);
  return `${clockLabel(schedule.deliveryWindowStart, locale)} – ${clockLabel(schedule.deliveryWindowEnd, locale)} (${locale === "en" ? "New York time" : "Nueva York"})`;
}

type OrderWindow = {
  fulfillment?: string; timeSlot?: unknown; confirmedTimeSlot?: unknown;
  deliveryWindowStart?: string; deliveryWindowEnd?: string;
};

/** Never infer a new window for old orders or a staff-agreed midday exception. */
export function orderDeliveryWindow(order: OrderWindow): { start: string; end: string } | null {
  return order.fulfillment === "delivery" && effectiveTimeSlot(order) === "morning" && validWindow(order.deliveryWindowStart, order.deliveryWindowEnd)
    ? { start: order.deliveryWindowStart!, end: order.deliveryWindowEnd! } : null;
}

export function orderTimeWindowLabel(order: OrderWindow, locale: "es" | "en" = "es"): string {
  return orderDeliveryWindow(order) ? deliveryWindowLabel(order, locale) : timeSlotLabel(effectiveTimeSlot(order), locale);
}

/** The exact instant the lead time counts back from. Pickup keeps its own rule. */
export function serviceDateStart(date: string, fulfillment: string, config: ScheduleInput = {}): number | null {
  if (!validServiceDate(date)) return null;
  const time = fulfillment === "delivery" ? deliverySchedule(config).deliveryWindowStart : "00:00";
  return parseNewYorkDateTime(`${date}T${time}`);
}

/** Last accepted creation instant, inclusive; formatted by the caller in New York. */
export function serviceOrderCutoff(date: string, fulfillment: string, config: ScheduleInput = {}): number | null {
  const start = serviceDateStart(date, fulfillment, config);
  return start === null ? null : start - SERVICE_LEAD_MS;
}

function instant(now: Date | number): number { return now instanceof Date ? now.getTime() : now; }

/** Only new customer reservations use this rule. Payments and staff changes do not. */
export function isServiceDateValid(date: string, fulfillment: string, config: ScheduleInput = {}, now: Date | number = new Date()): boolean {
  const schedule = deliverySchedule(config);
  const start = serviceDateStart(date, fulfillment, schedule);
  const cutoff = instant(now) + SERVICE_LEAD_MS;
  return start !== null && Number.isFinite(cutoff) && start >= cutoff
    && (fulfillment !== "delivery" || isDeliveryDate(date, schedule));
}

function followingDate(date: string): string {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  const next = day.toISOString().slice(0, 10);
  return validServiceDate(next) ? next : "";
}

/** First eligible date in New York, including configured delivery exceptions. */
export function minServiceDate(fulfillment: string, config: ScheduleInput = {}, now: Date | number = new Date()): string {
  const cutoff = instant(now) + SERVICE_LEAD_MS;
  if (!Number.isFinite(new Date(cutoff).getTime())) return "";
  let date = newYorkDateTime(cutoff).slice(0, 10);
  if (!validServiceDate(date)) return "";
  if (fulfillment !== "delivery") {
    return isServiceDateValid(date, fulfillment, config, now) ? date : followingDate(date);
  }
  const schedule = deliverySchedule(config);
  if (schedule.deliveryDays.length === 0) {
    return Object.keys(schedule.deliveryExceptions).sort().find(day => isServiceDateValid(day, fulfillment, schedule, now)) ?? "";
  }
  // Each explicit closure can skip at most one service day. This bound also
  // handles a calendar with just one recurring day and all 100 exceptions.
  for (let offset = 0; date && offset <= 7 * (Object.keys(schedule.deliveryExceptions).length + 1); offset++) {
    if (isServiceDateValid(date, fulfillment, schedule, now)) return date;
    date = followingDate(date);
  }
  return "";
}

/** First millisecond when the current eligible date crosses its real 24h cutoff. */
export function nextServiceDateChangeAt(fulfillment: string, config: ScheduleInput = {}, now: Date | number = new Date()): number | null {
  const cutoff = serviceOrderCutoff(minServiceDate(fulfillment, config, now), fulfillment, config);
  return cutoff === null ? null : cutoff + 1;
}

export function serviceLeadTimeLabel(fulfillment: string, config: ScheduleInput = {}, locale: "es" | "en" = "es"): string {
  if (fulfillment === "delivery") return locale === "en"
    ? `Order at least ${MIN_LEAD_HOURS} hours before the delivery window starts: ${deliveryWindowLabel(config, locale)}.`
    : `Pide con al menos ${MIN_LEAD_HOURS} horas antes del inicio de la franja de delivery: ${deliveryWindowLabel(config, locale)}.`;
  return locale === "en"
    ? `Order at least ${MIN_LEAD_HOURS} hours before the selected day starts in New York.`
    : `Pide con al menos ${MIN_LEAD_HOURS} horas antes del inicio del día elegido en Nueva York.`;
}

export function serviceDateWarning(date: string, fulfillment: string, config: ScheduleInput = {}, now: Date | number = new Date(), locale: "es" | "en" = "es"): string | null {
  if (!validServiceDate(date)) return locale === "en" ? "Choose a valid date." : "Selecciona una fecha válida.";
  const cutoff = serviceOrderCutoff(date, fulfillment, config);
  if (cutoff === null || !Number.isFinite(instant(now)) || instant(now) > cutoff) return serviceLeadTimeLabel(fulfillment, config, locale);
  return deliveryDateWarning(date, fulfillment, deliverySchedule(config), locale);
}

/** A public delivery has one window; legacy/admin slots remain supported elsewhere. */
export function publicTimeSlotWarning(slot: unknown, fulfillment: string, config: ScheduleInput = {}, locale: "es" | "en" = "es"): string | null {
  if (slot != null && !isTimeSlot(slot)) return locale === "en" ? "Choose a valid time window." : "Selecciona una franja válida.";
  if (fulfillment !== "delivery" || slot == null || slot === "morning") return null;
  return locale === "en" ? `Delivery is available only from ${deliveryWindowLabel(config, locale)}.`
    : `El delivery se realiza únicamente de ${deliveryWindowLabel(config, locale)}.`;
}

