import { CATALOG_BY_ID, MIN_LEAD_HOURS } from "./catalog";
import type { DeliveryAddress, OrderItem } from "./types";
import type { Locale } from "./i18n";
import { validServiceDate } from "./serviceSchedule";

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
  if (unit === "dozen") return `${fmtQty(qty)} ${dz}`;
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
  items: Pick<OrderItem, "productId" | "name" | "emoji" | "qty" | "unit">[],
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
      return fmtQty(i.qty) + (i.unit === "dozen" ? dozen : "× ") + noun;
    })
    .join(" · ");
}

/** Earliest candidate date in New York. A date alone does not define a delivery instant. */
export function minPickupDate(now: Date = new Date()): string {
  const d = new Date(now.getTime() + MIN_LEAD_HOURS * 60 * 60 * 1000);
  return newYorkDateInput(d);
}

/** The bakery's calendar date, independent of the customer or server timezone. */
export function newYorkDateInput(date: Date): string {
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

/** Validate the candidate day; exact lead time also needs a defined service hour. */
export function isPickupDateValid(dateStr: string, now: Date = new Date()): boolean {
  return validServiceDate(dateStr) && dateStr >= minPickupDate(now);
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
