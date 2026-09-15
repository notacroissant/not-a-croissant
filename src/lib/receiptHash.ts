/** Identifies the exact uploaded image even though Storage reuses its path. */
export async function receiptImageHash(file: Blob): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  try {
    const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
    return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  } catch { return null; } // Keep receipt uploads usable on older browsers.
}
