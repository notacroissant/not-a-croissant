/** A shareable link selects a code, never grants a benefit or reserves a use. */
export const PROMOTION_ORIGIN = "https://www.notacroissant.com";
export const PROMOTION_STORAGE_KEY = "nac_linked_promotion_v1";
export const PROMOTION_TTL_MS = 24 * 60 * 60 * 1000;
export interface PromotionSelection { code: string; expiresAt: number }

export function promotionCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  // Reject, do not truncate: an overlong link must not become another valid code.
  return /^[A-Z0-9_-]{3,40}$/.test(code) ? code : null;
}
export function promotionUrl(raw: string): string {
  const code = promotionCode(raw);
  if (!code) throw new Error("Código de promoción inválido.");
  return `${PROMOTION_ORIGIN}/promo/${encodeURIComponent(code)}`;
}
export function readPromotionSelection(raw: string | null, now = Date.now()): PromotionSelection | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    const code = promotionCode(value?.code);
    if (!code || !Number.isSafeInteger(value.expiresAt) || value.expiresAt <= now || value.expiresAt > now + PROMOTION_TTL_MS + 60_000) return null;
    return { code, expiresAt: value.expiresAt };
  } catch { return null; }
}
export function promotionDestination(raw: unknown, search: URLSearchParams): string {
  const target = new URL(promotionCode(raw) === "THANKSNOT35" ? "/app/checkout" : "/app", PROMOTION_ORIGIN);
  const code = promotionCode(raw);
  if (code) target.searchParams.set("promo", code);
  else target.searchParams.set("promo_error", "invalid");
  // Never accept a next/redirect URL, identity or private-order token from a link.
  for (const key of ["lang", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]) {
    const value = search.get(key);
    if (value && value.length <= 150 && (key !== "lang" || value === "en" || value === "es")) target.searchParams.set(key, value);
  }
  return `${target.pathname}${target.search}`;
}
