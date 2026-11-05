import { customerErrorMessage } from "./i18n/customerError";

type Locale = "es" | "en";
type Line = { productId: string; qty: number };
const THANKSGIVING = "THANKSNOT35";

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
    message.includes("El combo requiere cantidades iguales") ||
    message.includes("Actualiza el carrito para aplicar") ||
    message.includes("Actualiza el carrito y vuelve")
  )) {
    const { classics, filled, extras } = thanksgivingQuantities(lines);
    if (extras) return en
      ? "Each $35 bundle includes 6 fresh classics and 6 dulce de leche/ham & cheese filled medialunas. Remove other varieties to use this code."
      : "Cada combo de $35 incluye 6 clásicas fresh y 6 rellenas de dulce de leche/jamón y queso. Quita las demás variedades para aplicar el código.";
    return en
      ? `To use ${THANKSGIVING}, add 6 classics and 6 filled for each $35 bundle (12+12 = $70). Your cart has ${classics} classics and ${filled} filled. Delivery is November 26.`
      : `Para usar ${THANKSGIVING}, añade 6 clásicas y 6 rellenas por cada combo de $35 (12+12 = $70). Tu carrito tiene ${classics} clásicas y ${filled} rellenas. Entrega el 26 de noviembre.`;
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
    ? "Each 6 classics + 6 filled is $35 plus delivery (12+12 = $70). Delivery is November 26. The code will apply to complete bundles."
    : "Cada 6 clásicas + 6 rellenas cuestan $35 más delivery (12+12 = $70). Entrega el 26 de noviembre. El código se aplica a los combos completos.";
  return locale === "en"
    ? "Choose your items and delivery date. We'll check the promotion requirements before checkout."
    : "Elige tus productos y la fecha. Comprobaremos los requisitos de la promoción antes de pagar.";
}
