import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { comprobarDireccion, textoDeDireccion } from "@/lib/direccionServer";
import {
  deliveryAreaIssue, deliveryAreaMessage, resolvedDeliveryBorough,
  type DeliveryAvailabilityResult, type DeliveryCoverageAddress,
} from "@/lib/deliveryArea";
import type { DireccionResuelta } from "@/lib/direccion";

export const runtime = "nodejs";
export const maxDuration = 15;
const MAX_BODY_BYTES = 2_048;
const TEN_MINUTES = 10 * 60 * 1_000;
const HOUR = 60 * 60 * 1_000;

function reply(body: DeliveryAvailabilityResult, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

function unavailable(message: string): DeliveryAvailabilityResult {
  return { coverage: "unverified", code: "DELIVERY_AREA_UNVERIFIED", address: null, formattedAddress: null, message };
}

/** Bound the stream as well as Content-Length: the header can be absent or false. */
async function boundedJson(req: Request): Promise<unknown> {
  if (Number(req.headers.get("content-length")) > MAX_BODY_BYTES) throw new Error("BODY_TOO_LARGE");
  if (!req.body) throw new Error("INVALID_BODY");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error("BODY_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function usableAddress(resolved: DireccionResuelta | null): DeliveryCoverageAddress | null {
  if (!resolved || resolved.precision !== "exacta" || !resolved.line1 || !resolved.city || !resolved.zip ||
    typeof resolved.lat !== "number" || typeof resolved.lng !== "number" ||
    !Number.isFinite(resolved.lat) || !Number.isFinite(resolved.lng)) return null;
  return {
    line1: resolved.line1, city: resolved.city, zip: resolved.zip, state: resolved.state,
    borough: resolvedDeliveryBorough(resolved), lat: resolved.lat, lng: resolved.lng,
  };
}

/** Anonymous preview only. It never creates a customer/order; checkout rechecks the address. */
export async function POST(req: Request) {
  let raw: unknown;
  try { raw = await boundedJson(req); }
  catch {
    return reply(unavailable("Escribe calle, número, ciudad y código postal válidos."), 400);
  }
  const body = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const locale = body.locale === "en" ? "en" : "es";
  const line1 = typeof body.line1 === "string" ? body.line1.trim() : "";
  const city = typeof body.city === "string" ? body.city.trim() : "";
  const zip = typeof body.zip === "string" ? body.zip.trim() : "";
  if (!line1 || line1.length > 140 || !city || city.length > 80 || !/^\d{5}(?:-\d{4})?$/.test(zip) ||
    [...line1, ...city].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
    (body.locale !== undefined && body.locale !== "es" && body.locale !== "en")) {
    return reply(unavailable(locale === "en"
      ? "Enter a valid street, building number, city and ZIP code."
      : "Escribe calle, número, ciudad y código postal válidos."), 400);
  }

  // The IP limit prevents repeated paid lookups; a global ceiling bounds Maps cost
  // even if an automated caller rotates IPs. These counters store no address.
  const individual = await rateLimit(`delivery-availability-${clientIp(req)}`, 20, TEN_MINUTES);
  const limit = individual.ok ? await rateLimit("delivery-availability-global", 1_000, HOUR) : individual;
  if (!limit.ok) return reply(unavailable(locale === "en"
    ? "Too many address checks. Wait a moment and try again."
    : "Demasiadas comprobaciones de dirección. Espera un momento y vuelve a intentarlo."), 429,
  { "Retry-After": String(limit.retryAfterSec) });

  try {
    const config = (await adminDb().doc("config/store").get()).data() ?? {};
    // Ignore any client-provided state, borough, coordinates or exception flag.
    const resolved = await comprobarDireccion(textoDeDireccion({ line1, city, zip }));
    const issue = deliveryAreaIssue(resolved, config);
    const address = usableAddress(resolved);
    if (issue === "DELIVERY_OUTSIDE_AREA" || issue === "DELIVERY_OUTSIDE_NY") {
      return reply({ coverage: "outside", code: issue, address,
        formattedAddress: resolved?.formateada || null, message: deliveryAreaMessage("DELIVERY_OUTSIDE_AREA", locale, config) });
    }
    if (issue || !address) return reply(unavailable(deliveryAreaMessage("DELIVERY_AREA_UNVERIFIED", locale)), 503);
    return reply({ coverage: "eligible", code: null, address, formattedAddress: resolved?.formateada || null,
      message: locale === "en" ? "We deliver to this address. Choose an available date." : "Llegamos a esta dirección. Elige una fecha disponible." });
  } catch {
    return reply(unavailable(deliveryAreaMessage("DELIVERY_AREA_UNVERIFIED", locale)), 503);
  }
}
