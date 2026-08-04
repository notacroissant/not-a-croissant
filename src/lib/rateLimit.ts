import { adminDb } from "@/lib/firebase/admin";

/** Best-effort client IP from the proxy headers Vercel sets. */
export function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for") || "";
  const first = xff.split(",")[0].trim();
  return first || req.headers.get("x-real-ip") || "unknown";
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
