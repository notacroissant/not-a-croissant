// Keep a lost-response retry tied to the same order after a page refresh.
// Only a digest and random ID are stored here, never contact or address details.
const STORAGE_KEY = "nac_checkout_attempt_v1";
export async function checkoutRequestId(payload: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload));
  const fingerprint = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "null");
    if (saved?.fingerprint === fingerprint && /^[a-f0-9-]{36}$/i.test(saved.requestId)) return saved.requestId;
  } catch { /* Storage is optional, in-memory retries still work. */ }
  const requestId = crypto.randomUUID();
  try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ fingerprint, requestId })); } catch { /* optional */ }
  return requestId;
}
export function clearCheckoutAttempt(): void {
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* optional */ }
}
