import { validServiceDate } from "./serviceSchedule";

// Keep a lost-response retry tied to the same order after a page refresh.
// Only the digest, random ID and date of a sent attempt are stored here;
// never the payload, contact information or address.
const STORAGE_KEY = "nac_checkout_attempt_v1";
interface SavedAttempt {
  fingerprint: string;
  requestId: string;
  // Older records have no marker: whether they reached the server is unknown.
  sent?: boolean;
  pickupDate?: string;
}

function readAttempt(): SavedAttempt | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "null");
    if (!saved || typeof saved.fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(saved.fingerprint)
      || typeof saved.requestId !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(saved.requestId)
      || saved.sent !== undefined && typeof saved.sent !== "boolean") return null;
    return {
      fingerprint: saved.fingerprint,
      requestId: saved.requestId,
      ...(typeof saved.sent === "boolean" ? { sent: saved.sent } : {}),
      ...(validServiceDate(saved.pickupDate) ? { pickupDate: saved.pickupDate } : {}),
    };
  } catch { return null; }
}

async function fingerprintFor(payload: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

export async function checkoutRequestId(payload: string): Promise<string> {
  const fingerprint = await fingerprintFor(payload);
  const saved = readAttempt();
  if (saved?.fingerprint === fingerprint) return saved.requestId;
  const requestId = crypto.randomUUID();
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ fingerprint, requestId, sent: false })); } catch { /* optional */ }
  return requestId;
}

/** Read only: a matching ID permits checking the server, never a new reservation. */
export async function recoverableCheckoutRequestId(payload: string): Promise<string | null> {
  try {
    const fingerprint = await fingerprintFor(payload);
    // Read after hashing so a cleared/replaced attempt cannot be resurrected
    // from metadata captured before an asynchronous digest completed.
    const saved = readAttempt();
    return saved?.fingerprint === fingerprint && saved.sent !== false ? saved.requestId : null;
  } catch { return null; }
}

/** May open the details form; submitting still requires an exact payload match. */
export function hasRecoverableCheckoutAttempt(): boolean {
  const saved = readAttempt();
  return saved !== null && saved.sent !== false;
}

/** Synchronous so no extra await can cross the final date check before fetch. */
export function markCheckoutAttemptSent(requestId: string, pickupDate: string): void {
  if (!validServiceDate(pickupDate)) return;
  const saved = readAttempt();
  if (!saved || saved.requestId !== requestId) return;
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ ...saved, sent: true, pickupDate })); } catch { /* optional */ }
}

/** Restore only the form's implicit date; an explicit selection always wins. */
export function rememberedSentPickupDate(): string | null {
  const saved = readAttempt();
  return saved?.sent === true ? saved.pickupDate ?? null : null;
}

export function clearCheckoutAttempt(): void {
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* optional */ }
}
