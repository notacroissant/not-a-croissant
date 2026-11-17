/** Delivery coverage is New York STATE, not just New York City. */
export type DeliveryAreaIssue = "DELIVERY_OUTSIDE_NY" | "DELIVERY_AREA_UNVERIFIED";

export function isNewYorkState(state: unknown): boolean {
  return typeof state === "string" && ["NY", "NEW YORK"].includes(state.trim().toUpperCase());
}

/** Only pass a server geocoding result here, never a customer's claimed state. */
export function deliveryAreaIssue(resolved: { state?: string } | null | undefined): DeliveryAreaIssue | null {
  if (!resolved?.state?.trim()) return "DELIVERY_AREA_UNVERIFIED";
  return isNewYorkState(resolved.state) ? null : "DELIVERY_OUTSIDE_NY";
}

export function deliveryAreaMessage(issue: DeliveryAreaIssue, locale: "es" | "en" = "es"): string {
  if (issue === "DELIVERY_OUTSIDE_NY") {
    return locale === "en"
      ? "Delivery is only available within New York State. Enter an address in New York State or choose pickup."
      : "Solo hacemos delivery dentro del estado de Nueva York. Introduce una dirección dentro del estado o elige pickup.";
  }
  return locale === "en"
    ? "We could not verify that this address is within New York State. Try again shortly or contact us."
    : "No pudimos verificar que la dirección esté dentro del estado de Nueva York. Reintenta en unos momentos o escríbenos.";
}

export function deliveryAreaResponse(issue: DeliveryAreaIssue, locale: "es" | "en" = "es") {
  // This is a definite pre-reservation rejection, not an uncertain order result.
  // Checkout must clear the terminal request ID so a later attempt can recheck Maps.
  return { code: issue, error: deliveryAreaMessage(issue, locale) };
}

export const deliveryAreaStatus = (issue: DeliveryAreaIssue) => issue === "DELIVERY_OUTSIDE_NY" ? 400 : 503;
