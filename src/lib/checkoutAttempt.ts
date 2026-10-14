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

/** Preserve old lost-response recovery only while the new checkbox is unchecked.
 * A new affirmative choice or a changed version needs its own attempt. */
async function fingerprintsFor(payload: string): Promise<string[]> {
  let current = payload;
  const legacy: string[] = [];
  try {
    const parsed = JSON.parse(payload);
    const order = parsed?.order;
    if (order && typeof order === "object" && !Array.isArray(order)
      && Object.prototype.hasOwnProperty.call(order, "customerPhone") && Object.prototype.hasOwnProperty.call(order, "paymentMethod")) {
      if (Object.prototype.hasOwnProperty.call(order, "whatsappConsentVersion")) return [await fingerprintFor(payload)];
      const versioned = Object.prototype.hasOwnProperty.call(order, "smsConsentVersion");
      if (versioned && order.smsConsent !== false) return [await fingerprintFor(payload)];
      const entries = Object.entries(order).filter(([name]) => !["smsConsent", "smsConsentLocale", "smsConsentVersion"].includes(name));
      if (versioned) legacy.push(JSON.stringify({ ...parsed, order: Object.fromEntries(entries) }));
      else if (Object.prototype.hasOwnProperty.call(order, "smsConsent") || Object.prototype.hasOwnProperty.call(order, "smsConsentLocale")) {
        current = JSON.stringify({ ...parsed, order: Object.fromEntries(entries) });
      }
      for (const consent of [false, true]) for (const locale of ["es", "en"]) {
        const previousOrder = Object.fromEntries(entries.flatMap(entry => entry[0] === "customerPhone"
          ? [entry, ["smsConsent", consent], ["smsConsentLocale", locale]] : [entry]));
        legacy.push(JSON.stringify({ ...parsed, order: previousOrder }));
      }
    }
  } catch { /* Non-checkout callers keep the original exact-string behavior. */ }
  return Promise.all([current, ...legacy].map(fingerprintFor));
}

export async function checkoutRequestId(payload: string): Promise<string> {
  const fingerprints = await fingerprintsFor(payload);
  const fingerprint = fingerprints[0];
  const saved = readAttempt();
  if (saved && fingerprints.includes(saved.fingerprint)) return saved.requestId;
  const requestId = crypto.randomUUID();
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ fingerprint, requestId, sent: false })); } catch { /* optional */ }
  return requestId;
}

/** Read only: a matching ID permits checking the server, never a new reservation. */
export async function recoverableCheckoutRequestId(payload: string): Promise<string | null> {
  try {
    const fingerprints = await fingerprintsFor(payload);
    // Read after ALL hashes so a cleared/replaced attempt cannot be resurrected
    // from metadata captured before an asynchronous digest completed.
    const saved = readAttempt();
    return saved && fingerprints.includes(saved.fingerprint) && saved.sent !== false ? saved.requestId : null;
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

