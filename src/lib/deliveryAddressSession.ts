import { DELIVERY_BOROUGHS, type DeliveryCoverageAddress } from "./deliveryArea";

const STORAGE_KEY = "nac.delivery-address.v1";
const MAX_AGE_MS = 30 * 60 * 1_000;

/** Stored addresses are only a convenience. Every checkout checks coverage again. */
export function isDeliveryCoverageAddress(value: unknown): value is DeliveryCoverageAddress {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const address = value as Record<string, unknown>;
  return typeof address.line1 === "string" && !!address.line1.trim() && address.line1.length <= 140
    && typeof address.city === "string" && !!address.city.trim() && address.city.length <= 80
    && typeof address.state === "string" && !!address.state.trim() && address.state.length <= 80
    && typeof address.zip === "string" && /^\d{5}(?:-\d{4})?$/.test(address.zip)
    && (address.borough === null || DELIVERY_BOROUGHS.some(borough => borough === address.borough))
    && typeof address.lat === "number" && Number.isFinite(address.lat) && Math.abs(address.lat) <= 90
    && typeof address.lng === "number" && Number.isFinite(address.lng) && Math.abs(address.lng) <= 180;
}

function addressOnly(address: DeliveryCoverageAddress): DeliveryCoverageAddress {
  const { line1, city, state, zip, borough, lat, lng } = address;
  return { line1, city, state, zip, borough, lat, lng };
}

export function clearStoredDeliveryAddress(): void {
  if (typeof window === "undefined") return;
  try { window.sessionStorage.removeItem(STORAGE_KEY); } catch { /* Storage can be unavailable in private sessions. */ }
}

export function saveStoredDeliveryAddress(address: DeliveryCoverageAddress): void {
  if (typeof window === "undefined" || !isDeliveryCoverageAddress(address)) return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, savedAt: Date.now(), address: addressOnly(address) }));
  } catch { /* The current form remains usable without storage. */ }
}

export function readStoredDeliveryAddress(): DeliveryCoverageAddress | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const stored: unknown = JSON.parse(raw);
    if (stored && typeof stored === "object" && !Array.isArray(stored)) {
      const value = stored as Record<string, unknown>;
      if (value.version === 1 && typeof value.savedAt === "number" && Number.isFinite(value.savedAt)
        && value.savedAt <= Date.now() && Date.now() - value.savedAt < MAX_AGE_MS
        && isDeliveryCoverageAddress(value.address)) return addressOnly(value.address);
    }
  } catch { /* Corrupt or inaccessible storage does not block entry. */ }
  clearStoredDeliveryAddress();
  return null;
}
