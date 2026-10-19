/** Defaults to four weeks; administrators can choose up to a year. */
export const PREPAID_DELIVERIES = 4;
export const MAX_PREPAID_DELIVERIES = 52;
export function validDeliveryCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_PREPAID_DELIVERIES;
}

export function prepaidDateLabel(date: string): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) ? new Intl.DateTimeFormat("es-US", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).format(parsed) : date;
}

export function fourWeeklyDates(first: string, count = PREPAID_DELIVERIES): string[] {
  if (!validDeliveryCount(count)) throw new Error("Elige entre 1 y 52 semanas completas.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(first)) throw new Error("Selecciona una primera fecha válida.");
  const time = Date.parse(`${first}T12:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== first) throw new Error("Selecciona una primera fecha válida.");
  const dates = Array.from({ length: count }, (_, i) => new Date(time + i * 7 * 86_400_000).toISOString().slice(0, 10));
  if (dates.some(date => !/^\d{4}-\d{2}-\d{2}$/.test(date))) throw new Error("Selecciona una primera fecha válida.");
  return dates;
}

export function prepaidAmountError(received: unknown, perDelivery: number, count = PREPAID_DELIVERIES): string | null {
  if (!validDeliveryCount(count)) return "Elige entre 1 y 52 semanas completas.";
  const expected = perDelivery * count;
  if (!Number.isSafeInteger(expected) || !Number.isSafeInteger(perDelivery) || perDelivery <= 0) return "Revisa los productos y el importe de cada entrega.";
  if (typeof received !== "number" || !Number.isSafeInteger(received) || received !== expected) {
    return "El pago debe cubrir exactamente las entregas seleccionadas, incluidos sus envíos. Una diferencia requiere revisión y no se registra como propina.";
  }
  return null;
}

export interface PrepaidPlanAllocation {
  id: string;
  deliveryNumber: number;
  deliveryCount: number;
  paidTotalCents: number;
  allocatedCents: number;
  paidAt: number;
  deliveries: { orderId: string; orderNum: string; date: string }[];
}
