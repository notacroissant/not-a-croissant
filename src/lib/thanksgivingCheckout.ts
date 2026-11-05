import type { Product } from "./types";

export const THANKSGIVING_CODE = "THANKSNOT35";
export const THANKSGIVING_DELIVERY_DATE = "2026-11-26";
export const THANKSGIVING_PRESET: Readonly<Record<string, number>> = { cf: 0.5, dl: 3, jq: 3 };

/** UI convenience only: the order API remains authoritative about coupons. */
export function isThanksgivingCode(code: unknown): boolean {
  return typeof code === "string" && code.trim().toUpperCase() === THANKSGIVING_CODE;
}

/** Keep existing baskets intact unless the customer explicitly replaces them. */
export function isThanksgivingBasket(lines: { productId: string; qty: number }[]): boolean {
  if (lines.some(l => !["cf", "dl", "jq"].includes(l.productId))) return false;
  const classics = lines.filter(l => l.productId === "cf").reduce((n, l) => n + l.qty * 12, 0);
  const filled = lines.filter(l => l.productId === "dl" || l.productId === "jq").reduce((n, l) => n + l.qty, 0);
  const count = Math.round(classics / 6);
  return count >= 1 && Math.abs(classics - filled) < 0.001 && Math.abs(classics - count * 6) < 0.001;
}

/** Presets must not quietly add inactive or sold-out products. */
export function thanksgivingPresetAvailable(catalog: Product[]): boolean {
  return Object.entries(THANKSGIVING_PRESET).every(([id, qty]) => {
    const p = catalog.find(product => product.id === id);
    return !!p && p.active !== false && (p.stock == null || p.stock >= qty);
  });
}
