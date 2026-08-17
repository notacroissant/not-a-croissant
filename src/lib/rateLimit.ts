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
  if (trusted?.trim()) return trusted.trim();
  const hops = (req.headers.get("x-forwarded-for") || "").split(",").map((h) => h.trim()).filter(Boolean);
  return hops[hops.length - 1] || "unknown";
}

/**
 * Simple fixed-window rate limiter backed by Firestore (`rateLimits/{key}`),
 * so it works across serverless instances without another service. Fails OPEN
 * on any Firestore error — protection, never a blocker for real users.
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
        tx.set(ref, { count: 1, windowStart: now });
        return { ok: true, retryAfterSec: 0 };
      }
      if (data.count >= limit) {
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((data.windowStart + windowMs - now) / 1000)) };
      }
      tx.update(ref, { count: data.count + 1 });
      return { ok: true, retryAfterSec: 0 };
    });
  } catch (e) {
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
