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

/** Geocode a free-form address to coordinates. Returns null if Maps is off or nothing matches. */
export async function geocodeAddress(query: string): Promise<{ lat: number; lng: number } | null> {
  const g = await ensureMaps();
  if (!g || !query.trim()) return null;
  try {
    const geocoder = new g.maps.Geocoder();
    const { results } = await geocoder.geocode({ address: query });
    const loc = results?.[0]?.geometry?.location;
    if (loc) return { lat: loc.lat(), lng: loc.lng() };
  } catch {
    // Geocoding API may be disabled — caller falls back to autocomplete / the draggable pin.
  }
  return null;
}
