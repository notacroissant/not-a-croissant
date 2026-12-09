/** Public delivery coverage is determined from server-resolved borough/county. */
export const DELIVERY_BOROUGHS = ["Brooklyn", "Manhattan", "Queens", "Bronx", "Staten Island"] as const;
export type DeliveryBorough = typeof DELIVERY_BOROUGHS[number];
export const DEFAULT_DELIVERY_BOROUGHS: readonly DeliveryBorough[] = ["Brooklyn", "Manhattan"];
export type DeliveryCoverageConfig = { deliveryBoroughs?: unknown };
export type DeliveryAreaIssue = "DELIVERY_OUTSIDE_AREA" | "DELIVERY_OUTSIDE_NY" | "DELIVERY_AREA_UNVERIFIED";

export type DeliveryCoverageAddress = {
  line1: string; city: string; state: string; zip: string;
  borough: DeliveryBorough | null; lat: number; lng: number;
};
export type DeliveryAvailabilityResult = {
  coverage: "eligible" | "outside" | "unverified";
  code: DeliveryAreaIssue | null;
  address: DeliveryCoverageAddress | null;
  formattedAddress: string | null;
  message: string;
};

/** An omitted setting keeps the launch policy; a saved empty list closes delivery. */
export function coverageConfig(raw?: DeliveryCoverageConfig | null): { deliveryBoroughs: DeliveryBorough[] } {
  if (raw?.deliveryBoroughs === undefined) return { deliveryBoroughs: [...DEFAULT_DELIVERY_BOROUGHS] };
  const values = raw.deliveryBoroughs;
  // A malformed saved setting must not silently broaden the public area.
  if (!Array.isArray(values) || values.some(value => !DELIVERY_BOROUGHS.includes(value))) return { deliveryBoroughs: [] };
  return { deliveryBoroughs: DELIVERY_BOROUGHS.filter(value => values.includes(value)) };
}

export function deliveryCoveragePatchError(raw: Record<string, unknown>): string | null {
  if (!Object.hasOwn(raw, "deliveryBoroughs")) return null;
  const values = raw.deliveryBoroughs;
  return !Array.isArray(values) || values.length > DELIVERY_BOROUGHS.length ||
    values.some(value => !DELIVERY_BOROUGHS.includes(value)) || new Set(values).size !== values.length
    ? "Elige zonas de delivery válidas, sin repetirlas." : null;
}

export function deliveryCoverageLabel(config?: DeliveryCoverageConfig | null, locale: "es" | "en" = "es"): string {
  const names = coverageConfig(config).deliveryBoroughs;
  if (!names.length) return locale === "en" ? "no delivery areas enabled" : "sin zonas de delivery habilitadas";
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(", ")}${locale === "en" ? " and " : " y "}${names[names.length - 1]}`;
}

export function isNewYorkState(state: unknown): boolean {
  return typeof state === "string" && ["NY", "NEW YORK"].includes(state.trim().toUpperCase());
}

type ResolvedArea = { state?: string; borough?: string; county?: string };
const normalized = (value: unknown) => typeof value === "string" ? value.trim().toUpperCase() : "";
const boroughNames: Record<string, DeliveryBorough> = {
  BROOKLYN: "Brooklyn", MANHATTAN: "Manhattan", QUEENS: "Queens", BRONX: "Bronx", "THE BRONX": "Bronx", "STATEN ISLAND": "Staten Island",
};
const countyBoroughs: Record<string, DeliveryBorough> = {
  KINGS: "Brooklyn", "NEW YORK": "Manhattan", QUEENS: "Queens", BRONX: "Bronx", RICHMOND: "Staten Island",
};

function areaEvidence(resolved: ResolvedArea) {
  const borough = boroughNames[normalized(resolved.borough)] ?? null;
  const countyName = normalized(resolved.county).replace(/\s+COUNTY$/, "");
  const county = countyBoroughs[countyName] ?? null;
  // A Brooklyn sublocality and a different county cannot authorize delivery.
  const conflict = !!borough && !!countyName && borough !== county;
  return { borough: conflict ? null : county ?? borough, conflict, hasCounty: !!countyName };
}

/** Never derive this from a customer's city label, ZIP prefix or submitted map pin. */
export function resolvedDeliveryBorough(resolved: ResolvedArea | null | undefined): DeliveryBorough | null {
  return resolved ? areaEvidence(resolved).borough : null;
}

/** The outer boundary is retained for explicit staff exceptions. */
export function newYorkStateIssue(resolved: ResolvedArea | null | undefined): DeliveryAreaIssue | null {
  if (!resolved?.state?.trim()) return "DELIVERY_AREA_UNVERIFIED";
  return isNewYorkState(resolved.state) ? null : "DELIVERY_OUTSIDE_NY";
}

/** Only pass a server geocoding result here, never a customer's claimed geography. */
export function deliveryAreaIssue(resolved: ResolvedArea | null | undefined, config?: DeliveryCoverageConfig | null): DeliveryAreaIssue | null {
  const stateIssue = newYorkStateIssue(resolved);
  if (stateIssue) return stateIssue;
  const evidence = areaEvidence(resolved!);
  if (evidence.conflict) return "DELIVERY_AREA_UNVERIFIED";
  if (!evidence.borough) return evidence.hasCounty ? "DELIVERY_OUTSIDE_AREA" : "DELIVERY_AREA_UNVERIFIED";
  return coverageConfig(config).deliveryBoroughs.includes(evidence.borough) ? null : "DELIVERY_OUTSIDE_AREA";
}

/** Called only after verifyAdmin: staff may explicitly waive the borough gate, never the state gate. */
export function adminDeliveryAreaIssue(resolved: ResolvedArea | null | undefined, exception: boolean, config?: DeliveryCoverageConfig | null): DeliveryAreaIssue | null {
  return newYorkStateIssue(resolved) ?? (exception ? null : deliveryAreaIssue(resolved, config));
}

export function deliveryAreaMessage(issue: DeliveryAreaIssue, locale: "es" | "en" = "es", config?: DeliveryCoverageConfig | null): string {
  if (issue === "DELIVERY_OUTSIDE_AREA") {
    if (!coverageConfig(config).deliveryBoroughs.length) return locale === "en"
      ? "Delivery is not available in any area right now. You can choose pickup."
      : "Por ahora no hay zonas habilitadas para delivery. Puedes elegir pickup.";
    const label = deliveryCoverageLabel(config, locale);
    return locale === "en"
      ? `Delivery is available in ${label}. Enter an address in one of these areas or choose pickup.`
      : `Hacemos delivery en ${label}. Introduce una dirección en estas zonas o elige pickup.`;
  }
  if (issue === "DELIVERY_OUTSIDE_NY") {
    return locale === "en"
      ? "Delivery is only available within New York State. Enter an address in New York State or choose pickup."
      : "Solo hacemos delivery dentro del estado de Nueva York. Introduce una dirección dentro del estado o elige pickup.";
  }
  return locale === "en"
    ? "We could not verify delivery coverage for this address. Check the street and ZIP code, try again shortly or contact us."
    : "No pudimos verificar la cobertura para esta dirección. Revisa la calle y el código postal, reintenta en unos momentos o escríbenos.";
}

export function deliveryAreaResponse(issue: DeliveryAreaIssue, locale: "es" | "en" = "es", config?: DeliveryCoverageConfig | null) {
  // This is a definite pre-reservation rejection, not an uncertain order result.
  return { code: issue, error: deliveryAreaMessage(issue, locale, config) };
}

export const deliveryAreaStatus = (issue: DeliveryAreaIssue) => issue === "DELIVERY_AREA_UNVERIFIED" ? 503 : 400;
