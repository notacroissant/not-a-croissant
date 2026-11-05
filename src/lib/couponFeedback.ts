import { customerErrorMessage } from "./i18n/customerError";

type Locale = "es" | "en";
type Line = { productId: string; qty: number };
const THANKSGIVING = "THANKSNOT35";

/** Date required by the currently offered Thanksgiving code (customer-side convenience only; the order API remains authoritative). */
export function couponRequiredDeliveryDate(raw: string): string | null {
  return raw.trim().toUpperCase() === THANKSGIVING ? "2026-11-26" : null;
}

function thanksgivingQuantities(lines: Line[]) {
  const classics = lines.filter(l => l.productId === "cf").reduce((sum, l) => sum + l.qty * 12, 0);
  const filled = lines.filter(l => ["dl", "jq"].includes(l.productId)).reduce((sum, l) => sum + l.qty, 0);
  const extras = lines.some(l => !["cf", "dl", "jq"].includes(l.productId));
  return { classics, filled, extras };
}

/** Friendly, actionable checkout feedback; never overrides server-side validation. */
export function couponFailureCopy(args: {
  code: string; reason: unknown; locale: Locale; lines: Line[]; date: string; fulfillment: "pickup" | "delivery";
  fallback: string;
}): string {
  const { code, reason, locale, lines, date, fulfillment, fallback } = args;
  const en = locale === "en";
  const message = typeof reason === "string" ? reason : "";
  // Only show requirements for a known special promotion; other coupons keep their own rules.
  if (code.toUpperCase() === THANKSGIVING && (
    message.includes("El combo requiere exactamente") ||
    message.includes("Esta promoción requiere combos completos") ||
    message.includes("Actualiza el carrito para aplicar") ||
    message.includes("Actualiza el carrito y vuelve")
  )) {
    const { classics, filled, extras } = thanksgivingQuantities(lines);
    if (extras) return en
      ? "This offer only includes complete sets of 6 fresh classics + 6 dulce de leche/ham & cheese filled medialunas per bundle. Remove other products to use the code."
      : "Esta oferta solo incluye combos de 6 clásicas fresh + 6 rellenas de dulce de leche/jamón y queso. Quita los demás productos para aplicar el código.";
    return en
      ? `Each Thanksgiving bundle needs 6 classics + 6 filled medialunas ($35). You can order 2 bundles (12+12 for $70) or more. Your cart has ${classics} classics and ${filled} filled. Choose delivery on November 26.`
      : `Cada combo de Thanksgiving lleva 6 clásicas + 6 rellenas ($35). Puedes pedir 2 combos (12+12 por $70) o más. Tu carrito tiene ${classics} clásicas y ${filled} rellenas. Selecciona delivery el 26 de noviembre.`;
  }
  if (code.toUpperCase() === THANKSGIVING && message.includes("Esta promoción es solo para entrega")) return en
    ? `This offer is exclusively for delivery on November 26, 2026. Your selected date is ${date || "not selected"}. Change the delivery date to apply it.`
    : `Esta oferta es exclusivamente para entrega el 26 de noviembre de 2026. Tu fecha es ${date || "sin seleccionar"}. Cámbiala para aplicar el código.`;
  if (code.toUpperCase() === THANKSGIVING && fulfillment !== "delivery" && message.includes("Esta promoción es para delivery")) return en
    ? "This offer is delivery-only. Select delivery and November 26 to use it."
    : "Esta oferta es solo para delivery. Selecciona entrega a domicilio el 26 de noviembre.";
  return customerErrorMessage(reason, locale, fallback);
}

/** Shown before a linked promotion has enough information to be validated. */
export function couponPreparationCopy(code: string, locale: Locale): string {
  if (code.toUpperCase() === THANKSGIVING) return locale === "en"
    ? "Thanksgiving: $35 per bundle of 6 fresh classics + 6 dulce de leche/ham & cheese filled medialunas. Order 12+12 for $70. Delivery on November 26 only; delivery fee extra."
    : "Thanksgiving: $35 por combo de 6 clásicas fresh + 6 rellenas de dulce de leche/jamón y queso. Puedes pedir 12+12 por $70. Solo delivery el 26 de noviembre; envío aparte.";
  return locale === "en"
    ? "Choose your items and delivery date. We'll check the promotion requirements before checkout."
    : "Elige tus productos y la fecha. Comprobaremos los requisitos de la promoción antes de pagar.";
}
