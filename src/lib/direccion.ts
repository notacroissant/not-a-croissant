/**
 * CUÁNDO UNA DIRECCIÓN ES EXACTA, Y NO SÓLO "ENCONTRADA".
 *
 * Google casi siempre encuentra algo. Escribe "Main St, New York" sin número y
 * te devuelve un punto: el centro de la calle. Escribe un número que no existe
 * y te devuelve otro: interpolado entre los dos vecinos. Los dos vienen con
 * coordenadas de verdad y con pinta de dirección de verdad.
 *
 * Hasta ahora se cogía `results[0]` y se guardaban sus coordenadas, tirando a la
 * basura lo único que distingue una cosa de la otra: `location_type` y
 * `partial_match`. El resultado es que un pedido podía salir a reparto con una
 * dirección "confirmada" que en realidad es una manzana entera, y eso no se
 * descubre hasta que alguien está parado en la calle con una caja.
 *
 * Aquí vive esa distinción, sin Google y sin red, para poder probarla.
 */

/** Lo que devuelve Google, recortado a lo que se mira. */
export interface ResultadoGoogle {
  formatted_address?: string;
  partial_match?: boolean;
  types?: string[];
  geometry?: {
    location?: { lat?: number; lng?: number };
    location_type?: string;
  };
  address_components?: { long_name?: string; short_name?: string; types?: string[] }[];
}

export type Precision = "exacta" | "aproximada" | "no-encontrada";

export interface DireccionResuelta {
  precision: Precision;
  line1: string;
  city: string;
  state: string;
  /** Trusted Google administrative components, kept separate from the city label. */
  borough?: string;
  county?: string;
  zip: string;
  lat: number | null;
  lng: number | null;
  /** Como la escribe Google, para enseñársela al cliente y que confirme. */
  formateada: string;
  /** Qué le falta, en una frase. Vacío cuando es exacta. */
  problema: string;
}

/**
 * Los niveles que valen para llevar una caja a una dirección concreta.
 *
 * ROOFTOP es el portal. RANGE_INTERPOLATED es un número calculado entre dos
 * conocidos: no es perfecto, pero cae en el tramo correcto de la cuadra y en
 * Nueva York es lo que se consigue en muchas calles residenciales. Rechazarlo
 * dejaría fuera direcciones perfectamente entregables.
 *
 * GEOMETRIC_CENTER sólo vale para un edificio identificado como premise o
 * subpremise, con dirección completa. El centro de una calle, ciudad o ZIP,
 * y cualquier resultado APPROXIMATE, siguen siendo áreas, no un edificio.
 */
const PRECISOS = new Set(["ROOFTOP", "RANGE_INTERPOLATED"]);

const de = (r: ResultadoGoogle, tipo: string) =>
  r.address_components?.find((c) => (c.types ?? []).includes(tipo));

const VACIA: DireccionResuelta = {
  precision: "no-encontrada",
  line1: "",
  city: "",
  state: "",
  borough: "",
  county: "",
  zip: "",
  lat: null,
  lng: null,
  formateada: "",
  problema: "Google no encuentra esa dirección. Revisa la calle, el número y el código postal.",
};

export function resolverDireccion(r: ResultadoGoogle | null | undefined): DireccionResuelta {
  if (!r) return VACIA;

  const lat = r.geometry?.location?.lat;
  const lng = r.geometry?.location?.lng;
  const coordsOk =
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    // 0,0 es un punto en el Atlántico. Es lo que sale cuando algo falló y
    // alguien rellenó los huecos con ceros.
    (lat !== 0 || lng !== 0);
  if (!coordsOk) return VACIA;

  const numero = de(r, "street_number")?.long_name?.trim() ?? "";
  const calle = de(r, "route")?.long_name?.trim() ?? "";
  const city =
    de(r, "locality")?.long_name?.trim() ||
    de(r, "sublocality_level_1")?.long_name?.trim() ||
    de(r, "sublocality")?.long_name?.trim() ||
    de(r, "postal_town")?.long_name?.trim() ||
    "";
  const state = de(r, "administrative_area_level_1")?.short_name?.trim() ?? "";
  const borough = de(r, "sublocality_level_1")?.long_name?.trim() || de(r, "sublocality")?.long_name?.trim() || "";
  const county = de(r, "administrative_area_level_2")?.long_name?.trim() ?? "";
  const zip = de(r, "postal_code")?.long_name?.trim() ?? "";
  const tipo = r.geometry?.location_type ?? "";

  const base = {
    line1: [numero, calle].filter(Boolean).join(" "),
    city,
    state,
    borough,
    county,
    zip,
    lat: lat as number,
    lng: lng as number,
    formateada: r.formatted_address?.trim() ?? "",
  };

  // El orden importa: se dice el problema MÁS CONCRETO que haya. "Falta el
  // número" se puede arreglar; "no es lo bastante precisa" no le dice a nadie
  // qué escribir distinto.
  if (!numero) {
    return { ...base, precision: "aproximada", problema: "Falta el número de la calle: sin él sólo se sabe la cuadra." };
  }
  if (!zip) {
    return { ...base, precision: "aproximada", problema: "Falta el código postal." };
  }
  if (r.partial_match === true) {
    return {
      ...base,
      precision: "aproximada",
      problema: "Google no encontró esa dirección exacta y devolvió la más parecida. Compruébala.",
    };
  }
  const edificioCompleto = tipo === "GEOMETRIC_CENTER" &&
    (r.types ?? []).some(type => type === "premise" || type === "subpremise") &&
    !!numero && !!calle && !!city && !!state && !!zip;
  if (!PRECISOS.has(tipo) && !edificioCompleto) {
    return {
      ...base,
      precision: "aproximada",
      problema: "Google ubica esa dirección por aproximación, no en un portal concreto.",
    };
  }
  return { ...base, precision: "exacta", problema: "" };
}

/** ¿Se puede salir a repartir con esto? */
export function sirveParaRepartir(d: DireccionResuelta): boolean {
  return d.precision === "exacta";
}
