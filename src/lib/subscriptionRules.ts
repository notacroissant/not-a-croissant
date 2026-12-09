import { halfDozenRuleOk, minQtyOf, smallestStep, soloHalfOk } from "./catalog";
import { deliveryMinimumMessage, deliveryMinimumMissing } from "./deliveryMinimum";
import { fmtQtyUnit } from "./format";
import type { Locale } from "./i18n";
import type { Fulfillment, Product } from "./types";
import { deliveryAreaMessage, type DeliveryAreaIssue } from "./deliveryArea";

/** Keep the existing subscription ceiling; quantities use each product's unit. */
export const MAX_SUBSCRIPTION_QTY = 50;

export interface SubscriptionIssue {
  code: DeliveryAreaIssue | "EMPTY" | "INVALID_ITEMS" | "UNAVAILABLE_PRODUCT" | "INVALID_QUANTITY" | "PRODUCT_MINIMUM" | "QUANTITY_LIMIT" | "DELIVERY_MINIMUM" | "HALF_DOZEN" | "MISSING_ADDRESS" | "UNPAID_ORDER" | "MISSING_PROFILE" | "NO_SERVICE_DATE" | "RESERVATION_FAILED";
  productId?: string;
  nameEs?: string;
  nameEn?: string;
  unit?: Product["unit"];
  minimumQty?: number;
  missingUnits?: number;
}

export interface SubscriptionSelection {
  items: Record<string, number>;
  issue: SubscriptionIssue | null;
}

/**
 * One selection check for the form, activation API and weekly order generator.
 * Revalidate the saved selection against today's catalog. Never silently drop
 * an unavailable line or increase its quantity: a recurring order needs review
 * when what the customer selected can no longer be sold as agreed.
 */
export function validateSubscriptionSelection(
  rawItems: unknown,
  catalog: readonly Product[],
  fulfillment: Fulfillment,
): SubscriptionSelection {
  const items: Record<string, number> = {};
  if (!rawItems || typeof rawItems !== "object" || Array.isArray(rawItems)) {
    return { items, issue: { code: "INVALID_ITEMS" } };
  }
  const byId = new Map(catalog.map(p => [p.id, p]));
  for (const [id, raw] of Object.entries(rawItems)) {
    if (raw === 0) continue;
    const product = byId.get(id);
    const info = product
      ? { productId: id, nameEs: product.nameEs, nameEn: product.nameEn, unit: product.unit }
      : { productId: id };
    if (!product || product.active === false) {
      return { items, issue: { code: "UNAVAILABLE_PRODUCT", ...info } };
    }
    const step = smallestStep(product);
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0
      || Math.abs(raw / step - Math.round(raw / step)) > 1e-6) {
      return { items, issue: { code: "INVALID_QUANTITY", ...info } };
    }
    const qty = Math.round(raw / step) * step;
    if (qty > MAX_SUBSCRIPTION_QTY) {
      return { items, issue: { code: "QUANTITY_LIMIT", ...info } };
    }
    const minimumQty = minQtyOf(product);
    if (qty < minimumQty) {
      return { items, issue: { code: "PRODUCT_MINIMUM", ...info, minimumQty } };
    }
    items[id] = qty;
  }
  if (Object.keys(items).length === 0) return { items, issue: { code: "EMPTY" } };
  const lines = Object.entries(items).map(([id, qty]) => {
    const p = byId.get(id)!;
    return { qty, dozenFactor: p.dozenFactor, soloOk: soloHalfOk(p) };
  });
  const missingUnits = deliveryMinimumMissing(fulfillment, lines);
  if (missingUnits > 0) return { items, issue: { code: "DELIVERY_MINIMUM", missingUnits } };
  if (!halfDozenRuleOk(lines)) return { items, issue: { code: "HALF_DOZEN" } };
  return { items, issue: null };
}

export function subscriptionIssueMessage(issue: SubscriptionIssue, locale: Locale = "es"): string {
  const en = locale === "en";
  const name = (en ? issue.nameEn || issue.nameEs : issue.nameEs) || issue.productId || (en ? "this product" : "este producto");
  switch (issue.code) {
    case "DELIVERY_OUTSIDE_NY":
    case "DELIVERY_OUTSIDE_AREA":
    case "DELIVERY_AREA_UNVERIFIED":
      return deliveryAreaMessage(issue.code, locale);
    case "UNPAID_ORDER":
      return en ? "Your previous weekly order is still unpaid. Pay it or contact us to cancel it before the next renewal." : "Tu pedido semanal anterior sigue pendiente de pago. Págalo o contáctanos para cancelarlo antes de la próxima renovación.";
    case "MISSING_PROFILE":
      return en ? "Your account is missing an email address. Contact us to update your details." : "Falta el correo de tu cuenta. Contáctanos para actualizar tus datos.";
    case "NO_SERVICE_DATE":
      return en ? "No service date is available for this week. Contact us to arrange your order." : "No hay fecha disponible esta semana. Contáctanos para coordinar tu pedido.";
    case "RESERVATION_FAILED":
      return en ? "We could not reserve this week's order. Contact us to check availability." : "No pudimos reservar el pedido de esta semana. Contáctanos para revisar la disponibilidad.";
    case "EMPTY":
      return en ? "Pick at least one product to start the subscription." : "Elige al menos un producto para activar la suscripción.";
    case "UNAVAILABLE_PRODUCT":
      return en ? `${name} is no longer available. Remove it and review your selection.` : `${name} ya no está disponible. Quítalo y revisa tu selección.`;
    case "INVALID_QUANTITY":
      return en ? `Review the quantity of ${name}; it must match the product's current selling increments.` : `Revisa la cantidad de ${name}; debe respetar las cantidades que se venden actualmente.`;
    case "PRODUCT_MINIMUM": {
      const minimum = fmtQtyUnit(issue.unit ?? "unit", issue.minimumQty ?? 1, locale);
      return en ? `The minimum order for ${name} is ${minimum}.` : `El pedido mínimo de ${name} es ${minimum}.`;
    }
    case "QUANTITY_LIMIT": {
      const maximum = fmtQtyUnit(issue.unit ?? "unit", MAX_SUBSCRIPTION_QTY, locale);
      return en ? `The subscription limit for ${name} is ${maximum}.` : `El límite de suscripción para ${name} es ${maximum}.`;
    }
    case "DELIVERY_MINIMUM":
      return deliveryMinimumMessage(issue.missingUnits ?? 0, locale);
    case "HALF_DOZEN":
      return en ? "Combine varieties to complete at least one dozen, or choose a product sold as a standalone half dozen." : "Combina variedades hasta completar al menos una docena, o elige un producto que se venda por media docena sola.";
    case "MISSING_ADDRESS":
      return en ? "Save your delivery address in My account before activating delivery." : "Guarda tu dirección en Mi cuenta antes de activar delivery.";
    default:
      return en ? "Review the products and quantities in your subscription." : "Revisa los productos y cantidades de tu suscripción.";
  }
}
