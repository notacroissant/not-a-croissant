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
 * Es lo que deja encender esto sin romper nada: sin llave, quien llama sigue su
 * camino con la dirección que escribió el cliente, exactamente como antes. Una
 * tienda a la que se le acaba la cuota de Google no puede dejar de vender.
 */
export async function comprobarDireccion(texto: string): Promise<DireccionResuelta | null> {
  const key = (process.env.GOOGLE_MAPS_SERVER_KEY || "").trim();
  if (!key || !texto.trim()) return null;

  const url = new URL(BASE);
  url.searchParams.set("address", texto);
  // Sólo Estados Unidos: el reparto es en Nueva York, y sin esto "Grand St"
  // puede resolver a una calle con el mismo nombre en otro país.
  url.searchParams.set("components", "country:US");
  url.searchParams.set("key", key);

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) {
      console.warn("[direccion] Google respondió", res.status);
      return null;
    }
    const data = (await res.json()) as { status?: string; results?: ResultadoGoogle[]; error_message?: string };
    // ZERO_RESULTS es una respuesta válida y significa "no existe": eso SÍ se
    // devuelve resuelto, para poder decírselo al cliente. Los demás estados
    // —cuota agotada, llave mal puesta— son un problema NUESTRO, y ahí no se
    // puede castigar a quien está comprando: se devuelve null y sigue.
    if (data.status === "ZERO_RESULTS") return resolverDireccion(null);
    if (data.status !== "OK") {
      console.warn("[direccion] Google:", data.status, data.error_message ?? "");
      return null;
    }
    return resolverDireccion(data.results?.[0]);
  } catch (e) {
    console.warn("[direccion] no se pudo preguntar a Google:", (e as Error).message);
    return null;
  } finally {
    clearTimeout(t);
  }
}
