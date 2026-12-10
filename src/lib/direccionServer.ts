import "server-only";
import { resolverDireccion, type DireccionResuelta, type ResultadoGoogle } from "./direccion";

/**
 * Preguntarle a Google por una dirección, DESDE EL SERVIDOR.
 *
 * Que sea desde el servidor es el punto entero. Hasta ahora la dirección se
 * confirmaba en el navegador del cliente y las coordenadas llegaban dentro de
 * la petición del pedido: el servidor sólo miraba que fueran números. O sea que
 * la "confirmación" la daba el mismo sitio del que hay que desconfiar, y
 * cualquiera podía mandar una calle inventada con unas coordenadas cualquiera.
 *
 * Aquí se vuelve a preguntar, y lo que se guarda es lo que contesta Google, no
 * lo que venía escrito en la petición.
 *
 * La llave es OTRA que la del navegador. La de `NEXT_PUBLIC_…` va dentro de la
 * página, así que está restringida por dominio y no sirve fuera de él; una
 * llave de servidor se restringe por API y no se enseña nunca.
 */
const BASE = "https://maps.googleapis.com/maps/api/geocode/json";
/** Google tarda lo que tarda, pero un pedido no puede quedarse colgado. */
const TIMEOUT_MS = 6_000;

type ProviderDiagnostic = {
  resultTypes: string[];
  locationType: string | null;
  partialMatch: boolean;
  componentTypes: string[][];
};
export type AddressVerificationDiagnostic = Partial<ProviderDiagnostic> & {
  outcome: "not-configured" | "invalid-query" | "http-error" | "zero-results" | "provider-error" | "resolved" | "timeout" | "transport-error" | "response-format-error";
  httpStatus?: number;
  providerStatus?: string;
};
type CheckedAddress = DireccionResuelta & { diagnostic?: AddressVerificationDiagnostic };
const safeTypes = (value: unknown): string[] => Array.isArray(value)
  ? value.filter((type): type is string => typeof type === "string" && /^[a-z0-9_]{1,64}$/.test(type)).slice(0, 20) : [];

export function comprobacionActiva(): boolean {
  return (process.env.GOOGLE_MAPS_SERVER_KEY || "").trim().length > 0;
}

/** La dirección en una línea, como se la mandamos a Google. */
export function textoDeDireccion(a: { line1?: string; city?: string; state?: string; zip?: string }): string {
  return [a.line1, a.city, [a.state, a.zip].filter(Boolean).join(" ")]
    .map((x) => (x ?? "").trim())
    .filter(Boolean)
    .join(", ");
}

/**
 * Devuelve `null` —y no un error— cuando la comprobación está apagada.
 *
 * `null` means unavailable, never verified. Delivery order creation and changes
 * must reject unverified state coverage; optional map previews can still render.
 */
export async function comprobarDireccion(texto: string, onDiagnostic?: (diagnostic: AddressVerificationDiagnostic) => void): Promise<CheckedAddress | null> {
  const diagnosticEnabled = process.env.VERCEL_GIT_COMMIT_REF === "fix/manhattan-address-verification-20261210";
  const report = (diagnostic: AddressVerificationDiagnostic) => { if (diagnosticEnabled) onDiagnostic?.(diagnostic); };
  const key = (process.env.GOOGLE_MAPS_SERVER_KEY || "").trim();
  if (!key) { report({ outcome: "not-configured" }); return null; }
  if (!texto.trim() || texto.length > 500) { report({ outcome: "invalid-query" }); return null; }

  const url = new URL(BASE);
  url.searchParams.set("address", texto);
  // Sólo Estados Unidos: el reparto es en Nueva York, y sin esto "Grand St"
  // puede resolver a una calle con el mismo nombre en otro país.
  url.searchParams.set("components", "country:US");
  url.searchParams.set("key", key);

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let httpStatus: number | undefined;
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    httpStatus = res.status;
    if (!res.ok) {
      report({ outcome: "http-error", httpStatus });
      console.warn("[direccion] Google respondió", res.status);
      return null;
    }
    const data = (await res.json()) as { status?: string; results?: ResultadoGoogle[]; error_message?: string };
    // ZERO_RESULTS es una respuesta válida y significa "no existe": eso SÍ se
    // devuelve resuelto, para poder decírselo al cliente. Los demás estados
    // —cuota agotada, llave mal puesta— son un problema del servicio. Se devuelve
    // null para que el llamador muestre un fallo temporal sin autorizar coverage.
    if (data.status === "ZERO_RESULTS") {
      report({ outcome: "zero-results", httpStatus, providerStatus: "ZERO_RESULTS" });
      return resolverDireccion(null);
    }
    if (data.status !== "OK") {
      const known = ["OVER_DAILY_LIMIT", "OVER_QUERY_LIMIT", "REQUEST_DENIED", "INVALID_REQUEST", "UNKNOWN_ERROR"];
      report({ outcome: "provider-error", httpStatus, providerStatus: known.includes(data.status ?? "") ? data.status : "OTHER" });
      console.warn("[direccion] Google:", data.status, data.error_message ?? "");
      return null;
    }
    const result = data.results?.[0];
    const resolved = resolverDireccion(result);
    if (resolved.precision !== "exacta") {
      // Diagnose the precision gate without logging the customer's address,
      // ZIP, coordinates, submitted query or API key. `problema` is local copy.
      console.warn("[direccion] precision-no-exacta", {
        precision: resolved.precision,
        problema: resolved.problema,
        resultTypes: result?.types ?? [],
        locationType: result?.geometry?.location_type ?? null,
        partialMatch: result?.partial_match === true,
        componentTypes: result?.address_components?.map(component => component.types ?? []) ?? [],
        state: resolved.state || null,
        borough: resolved.borough || null,
        county: resolved.county || null,
      });
    }
    // TEMPORARY candidate-only diagnostics. Remove before merging to main.
    if (diagnosticEnabled) {
      const locationType = result?.geometry?.location_type;
      const diagnostic: AddressVerificationDiagnostic = {
        outcome: "resolved", httpStatus, providerStatus: "OK",
        resultTypes: safeTypes(result?.types),
        locationType: typeof locationType === "string" && /^[A-Z_]{1,64}$/.test(locationType) ? locationType : null,
        partialMatch: result?.partial_match === true,
        componentTypes: result?.address_components?.slice(0, 30).map(component => safeTypes(component.types)) ?? [],
      };
      report(diagnostic);
      return { ...resolved, diagnostic };
    }
    return resolved;
  } catch (e) {
    report({ outcome: ctrl.signal.aborted ? "timeout" : httpStatus === undefined ? "transport-error" : "response-format-error", httpStatus });
    console.warn("[direccion] no se pudo preguntar a Google:", (e as Error).message);
    return null;
  } finally {
    clearTimeout(t);
  }
}
