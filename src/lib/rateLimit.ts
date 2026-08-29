import { adminDb } from "@/lib/firebase/admin";

/**
 * IP de quien llama, tomada sólo de cabeceras que pone el proxy.
 *
 * `x-forwarded-for` es una lista y el PRIMER elemento es el que manda el
 * cliente: se elige libremente. Usarlo como clave del límite era regalar
 * intentos infinitos con cambiar una cabecera — y con eso se caen todos los
 * límites por IP (cupones, newsletter, pre-pedidos, aceptar invitaciones).
 *
 * Vercel escribe `x-vercel-forwarded-for` y `x-real-ip` con la IP real y pisa
 * lo que venga del cliente, así que se prefieren esas. Como último recurso se
 * usa el ÚLTIMO elemento de `x-forwarded-for`, que es el hop más cercano al
 * proxy y el único que el cliente no puede empujar.
 */
export function clientIp(req: Request): string {
  const trusted = req.headers.get("x-vercel-forwarded-for") || req.headers.get("x-real-ip");
  if (trusted?.trim()) return bloqueDeIp(trusted.trim());
  const hops = (req.headers.get("x-forwarded-for") || "").split(",").map((h) => h.trim()).filter(Boolean);
  return bloqueDeIp(hops[hops.length - 1] || "unknown");
}

/**
 * La IP, agrupada por bloque cuando es IPv6.
 *
 * A un servidor con IPv6 le dan un /64 entero: 18 trillones de direcciones, y
 * `curl --interface` elige una distinta en cada petición. Limitando por IP
 * exacta, cada llamada caía en una clave nueva y NUNCA llegaba al tope — además
 * de dejar un documento por petición en `rateLimits`. Los cuatro primeros
 * grupos son la parte que asignan de verdad; lo de después lo elige la máquina.
 *
 * IPv4 se deja tal cual: ahí una dirección sí es una máquina.
 */
export function bloqueDeIp(ip: string): string {
  if (!ip.includes(":")) return ip;
  const grupos = ip.split(":");
  return grupos.slice(0, 4).join(":") + "::/64";
}

/**
 * Simple fixed-window rate limiter backed by Firestore (`rateLimits/{key}`),
 * so it works across serverless instances without another service.
 *
 * **Falla abierto ante un fallo de Firestore, pero CERRADO ante contención.**
 * La diferencia importa y costó encontrarla: cuando llegan doscientas peticiones
 * a la vez a la misma clave, las transacciones compiten por el mismo documento,
 * agotan los reintentos y lanzan ABORTED. Con un único `catch` que dejaba pasar
 * todo, el limitador se rendía JUSTO en la avalancha para la que existe. Un
 * Firestore caído sí es motivo para dejar pasar —no vamos a cerrar la tienda
 * porque falle la base— pero "hay demasiada gente pidiendo lo mismo" es
 * exactamente lo que hay que frenar.
 *
 * @returns ok=false when the caller is over `limit` within `windowMs`.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): Promise<{ ok: boolean; retryAfterSec: number }> {
  const ref = adminDb().doc(`rateLimits/${key.replace(/\//g, "_")}`);
  const now = Date.now();
  try {
    return await adminDb().runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.exists ? (snap.data() as { count: number; windowStart: number }) : null;
      if (!data || now - data.windowStart >= windowMs) {
        // `expiresAt` es para el TTL de Firestore: sin él, cada clave (y cada
        // IP) dejaba un documento en `rateLimits` para siempre. Hay que activar
        // la política de TTL sobre este campo en la consola una vez.
        tx.set(ref, { count: 1, windowStart: now, expiresAt: new Date(now + windowMs * 2) });
        return { ok: true, retryAfterSec: 0 };
      }
      if (data.count >= limit) {
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((data.windowStart + windowMs - now) / 1000)) };
      }
      tx.update(ref, { count: data.count + 1 });
      return { ok: true, retryAfterSec: 0 };
    });
  } catch (e) {
    // ABORTED (código 10) = contención sobre la misma clave, o sea justo lo que
    // este limitador existe para frenar. Se responde 429 y se pide esperar.
    const code = (e as { code?: number | string }).code;
    if (code === 10 || code === "aborted" || /ABORTED|too much contention/i.test(String((e as Error).message))) {
      console.warn("[rateLimit] contención en", key, "→ 429");
      return { ok: false, retryAfterSec: 5 };
    }
    console.error("[rateLimit] failed (allowing request)", e);
    return { ok: true, retryAfterSec: 0 };
  }
}

/** 429 response with a Retry-After header. */
export function tooManyRequests(retryAfterSec: number) {
  return new Response(
    JSON.stringify({ error: "Demasiadas solicitudes. Espera un momento y prueba de nuevo." }),
    { status: 429, headers: { "Content-Type": "application/json", "Retry-After": String(retryAfterSec) } }
  );
}
