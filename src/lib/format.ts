import { CATALOG_BY_ID, MIN_LEAD_HOURS } from "./catalog";
import type { DeliveryAddress, OrderItem } from "./types";
import type { Locale } from "./i18n";
import { validServiceDate } from "./serviceSchedule";
import { parseNewYorkDateTime } from "./paymentDate";

// Money lives in ./money so the catalog can format prices without importing
// this file (which imports the catalog). Re-exported so callers don't care.
export { fmtCents, fmtCentsShort } from "./money";

/** Render a quantity with a proper fraction: 0.5 → "½", 1.5 → "1½", 2 → "2". */
export function fmtQty(qty: number): string {
  const whole = Math.floor(qty);
  const hasHalf = qty - whole >= 0.5;
  if (!hasHalf) return String(whole);
  return whole > 0 ? `${whole}½` : "½";
}

/**
 * Read a quantity the way a person would type it, and the round-trip partner of
 * `fmtQty`: "½", "1½", "0.5", ",5" and "2" all land where you'd expect. Returns
 * NaN for anything it can't read, so callers can show the field as invalid.
 */
export function parseQty(raw: string): number {
  const s = raw.trim().replace(",", ".");
  if (s === "") return NaN;
  if (s.endsWith("½")) {
    const head = s.slice(0, -1).trim();
    if (head === "") return 0.5;
    const n = Number(head);
    return Number.isFinite(n) ? n + 0.5 : NaN;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/**
 * A quantity with its unit, the way the shop says it: "½ doc", "2 doc", "6 u".
 * Unit products that cross into whole dozens read as dozens, because that's how
 * they're priced and how the customer thinks about them.
 */
export function fmtQtyUnit(unit: "dozen" | "unit", qty: number, locale: Locale = "es"): string {
  const dz = locale === "en" ? "dz" : "doc";
  if (unit === "dozen") {
    if (Math.abs(qty * 2 - Math.round(qty * 2)) > 0.000001 && Math.abs(qty * 12 - Math.round(qty * 12)) < 0.000001) return `${Math.round(qty * 12)} u`;
    return `${fmtQty(qty)} ${dz}`;
  }
  if (qty >= 12 && qty % 12 === 0) return `${qty / 12} ${dz}`;
  return `${fmtQty(qty)} u`;
}

/** Build the short human description used across orders, e.g. "1 doz clásicas fresh · 2× dulce de leche". */
/**
 * Las líneas de un pedido, en una frase.
 *
 * Pide sólo los campos que usa —y no un `OrderItem` entero— para que también
 * pueda describir una lista RECORTADA: la que el servidor le manda al
 * repartidor no lleva precios, y no tiene por qué llevarlos para decir "2 doz
 * clásicas".
 */
export function describeItems(
  items: (Pick<OrderItem, "productId" | "name" | "emoji" | "qty" | "unit"> & Partial<Pick<OrderItem, "promotionGift" | "giftUnits">>)[],
  locale: Locale = "es"
): string {
  const en = locale === "en";
  const dozen = en ? " dz " : " doz ";
  return items
    .filter((i) => i.qty > 0)
    .map((i) => {
      const p = CATALOG_BY_ID[i.productId];
      const name = en ? p?.nameEn ?? p?.nameEs ?? i.name : p?.nameEs ?? i.name;
      const noun = name.toLowerCase().replace("rellenas ", "");
      if (i.promotionGift) return `${i.giftUnits ?? Math.round(i.qty * (i.unit === "dozen" ? 12 : 1))}× ${noun} (${en ? "free gift" : "regalo"})`;
      if (i.unit === "dozen" && Math.abs(i.qty * 2 - Math.round(i.qty * 2)) > 0.000001) return `${Math.round(i.qty * 12)}× ${noun}`;
      return fmtQty(i.qty) + (i.unit === "dozen" ? dozen : "× ") + noun;
    })
    .join(" · ");
}

const PICKUP_LEAD_MS = MIN_LEAD_HOURS * 60 * 60 * 1000;

/** The start of a service date, not an invented pickup or delivery appointment. */
export function newYorkDateStart(date: string): number | null {
  return validServiceDate(date) ? parseNewYorkDateTime(`${date}T00:00`) : null;
}

/**
 * There must be 24 real hours before the selected day starts in New York.
 * Adding a calendar day is not the same as adding 24 hours across DST.
 */
export function minPickupDate(now: Date = new Date()): string {
  const cutoff = new Date(now.getTime() + PICKUP_LEAD_MS);
  if (!Number.isFinite(cutoff.getTime())) return "";
  const date = newYorkDateInput(cutoff);
  const start = newYorkDateStart(date);
  if (start === null) return "";
  if (start >= cutoff.getTime()) return date;
  // Advance the calendar label, then interpret midnight in New York again.
  const following = new Date(`${date}T12:00:00Z`);
  following.setUTCDate(following.getUTCDate() + 1);
  const next = following.toISOString().slice(0, 10);
  return newYorkDateStart(next) === null ? "" : next;
}

/** First millisecond when the current minimum date becomes too soon. */
export function nextPickupDateChangeAt(now: Date = new Date()): number | null {
  const start = newYorkDateStart(minPickupDate(now));
  return start === null ? null : start - PICKUP_LEAD_MS + 1;
}

/** The bakery's calendar date, independent of the customer or server timezone. */
export function newYorkDateInput(date: Date): string {
  if (!Number.isFinite(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function toDateInput(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Inclusive at exactly 24 hours before the selected New York midnight. */
export function isPickupDateValid(dateStr: string, now: Date = new Date()): boolean {
  const start = newYorkDateStart(dateStr);
  const cutoff = now.getTime() + PICKUP_LEAD_MS;
  return start !== null && Number.isFinite(cutoff) && start >= cutoff;
}

/** One-line address string, e.g. "123 Bedford Ave, Apt 4 · Brooklyn 11211". */
export function formatAddress(a: DeliveryAddress): string {
  const parts = [a.line1, a.line2].filter(Boolean).join(", ");
  return `${parts} · ${a.city} ${a.zip}`.trim();
}

/** A Google Maps directions link for an address — no API key required. */
export function mapsUrl(a: DeliveryAddress): string {
  const q = [a.line1, a.line2, a.city, a.zip].filter(Boolean).join(", ");
  return "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(q);
}

export function formatOrderDate(epochMs: number, locale: Locale = "es"): string {
  return new Date(epochMs).toLocaleDateString(locale === "en" ? "en-US" : "es-AR", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}
