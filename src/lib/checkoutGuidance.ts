/** Presentation only: never relax server address checks or change order retries. */
import { deliveryAreaMessage, type DeliveryCoverageConfig } from "./deliveryArea";

export type AddressIssueKind = "number" | "zip" | "not-found" | "approximate" | "outside-area";
export type CheckoutAddressIssue = { kind: AddressIssueKind; addressKey: string };

const legacyAddressErrors: Record<string, AddressIssueKind> = {
  "Falta el número de la calle: sin él sólo se sabe la cuadra": "number",
  "Falta el código postal": "zip",
  "Google no encuentra esa dirección. Revisa la calle, el número y el código postal": "not-found",
  "Google no encontró esa dirección exacta y devolvió la más parecida. Compruébala": "approximate",
  "Google ubica esa dirección por aproximación, no en un portal concreto": "approximate",
  "No pudimos confirmar esa dirección. Revísala y elige una de las sugerencias": "not-found",
  "No pudimos confirmar esa dirección": "not-found",
};

/** Classify the original API response BEFORE generic language fallbacks hide it. */
export function checkoutAddressIssue(response: unknown): AddressIssueKind | null {
  if (!response || typeof response !== "object" || Array.isArray(response)) return null;
  const body = response as Record<string, unknown>;
  if (body.code === "DELIVERY_OUTSIDE_NY" || body.code === "DELIVERY_OUTSIDE_AREA") return "outside-area";
  if (body.code === "ADDRESS_UNCONFIRMED") return body.field === "zip" ? "zip" : "approximate";
  if (typeof body.error !== "string") return null;
  const message = body.error.trim().replace(/\.$/, "");
  return Object.hasOwn(legacyAddressErrors, message) ? legacyAddressErrors[message] : null;
}

/** Bind a validation result to the exact address that was submitted, not later edits. */
export function checkoutAddressKey(address: { line1: string; city: string; zip: string }): string {
  return JSON.stringify([address.line1.trim(), address.city.trim(), address.zip.trim()]);
}

export function checkoutAddressCopy(kind: AddressIssueKind, locale: "es" | "en", config?: DeliveryCoverageConfig | null) {
  const en = locale === "en";
  const messages: Record<AddressIssueKind, string> = en ? {
    number: "Add the building number before the street name, then try again.",
    zip: "Check the ZIP code for this street address, then try again.",
    "not-found": "Check the building number, street and ZIP code. Choose a matching address suggestion when available.",
    approximate: "We found the area, but not the exact address. Check the building number and ZIP code before trying again.",
    "outside-area": deliveryAreaMessage("DELIVERY_OUTSIDE_AREA", "en", config),
  } : {
    number: "Añade el número del edificio junto al nombre de la calle y vuelve a intentarlo.",
    zip: "Revisa el código postal de esta dirección y vuelve a intentarlo.",
    "not-found": "Revisa el número del edificio, la calle y el código postal. Elige una sugerencia que coincida cuando aparezca.",
    approximate: "Encontramos la zona, pero no la dirección exacta. Revisa el número del edificio y el código postal antes de continuar.",
    "outside-area": deliveryAreaMessage("DELIVERY_OUTSIDE_AREA", "es", config),
  };
  return {
    field: kind === "zip" ? "zip" as const : "street" as const,
    title: en ? "Check your delivery address" : "Revisa tu dirección de entrega",
    message: messages[kind],
    action: en ? "Review address" : "Revisar dirección",
    help: en ? "Address correct? Contact us" : "¿La dirección es correcta? Escríbenos",
    pending: en ? "Your request has not been sent." : "Tu solicitud todavía no se ha enviado.",
  };
}
