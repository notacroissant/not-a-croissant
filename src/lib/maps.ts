"use client";

import { importLibrary, setOptions } from "@googlemaps/js-api-loader";

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";

/** True when a Google Maps API key is configured. Features fall back gracefully when false. */
export function mapsEnabled(): boolean {
  return KEY.length > 0;
}

/**
 * Whether to show the live delivery tracking (customer map + driver GPS sharing).
 * Off by default — set NEXT_PUBLIC_LIVE_TRACKING=1 to re-enable. Requires Maps too.
 * The delivery option itself (address, admin/driver panels) stays available regardless.
 */
export function liveTrackingEnabled(): boolean {
  return process.env.NEXT_PUBLIC_LIVE_TRACKING === "1" && mapsEnabled();
}

let configured = false;
let ready: Promise<typeof google> | null = null;

/**
 * Ensure the Google Maps JS API (maps + marker + places) is loaded. Resolves to the
 * `google` namespace, or null when no API key is configured.
 */
export async function ensureMaps(): Promise<typeof google | null> {
  if (!KEY) return null;
  if (!configured) {
    setOptions({ key: KEY, v: "weekly" });
    configured = true;
  }
  if (!ready) {
    ready = Promise.all([
      importLibrary("maps"),
      importLibrary("marker"),
      importLibrary("places"),
      importLibrary("geocoding"),
    ]).then(() => google);
  }
  return ready;
}

/**
 * Aquí vivía `geocodeAddress`, y se quitó a propósito.
 *
 * Geocodificaba desde el navegador y devolvía las coordenadas del primer
 * resultado sin mirar nada más. Google casi siempre devuelve algo: una calle
 * sin número resuelve a su centro, y eso pasaba como dirección confirmada.
 * Además la confirmación la daba el propio navegador del cliente, que es de
 * donde no hay que fiarse.
 *
 * Ahora lo hace el servidor en /api/direccion, que sí mira la precisión de la
 * respuesta (ver src/lib/direccion.ts). Si vuelve a hacer falta geocodificar
 * en el navegador, es por ahí.
 */
