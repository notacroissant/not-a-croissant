import type { Product } from "./types";
import { fmtCentsShort } from "./money";

/**
 * Sanity checks on a product's prices, written for the person typing them.
 *
 * They exist because the same box means different things on different products
 * — on clásicas it's the price of a whole dozen, on rellenas the price of ONE
 * medialuna — so putting a number in the wrong one is easy and nothing else
 * catches it: the only validation is "greater than zero".
 *
 * These WARN, they never block. The owner sets the prices and may well have a
 * reason; the job here is to make a mistake visible, not to argue.
 */

/** Below this, a per-dozen price is almost certainly a per-unit price. */
const DOZEN_LOOKS_LIKE_A_UNIT = 1000; // $10 for twelve
/** Above this, a per-unit price is almost certainly a per-dozen price. */
const UNIT_LOOKS_LIKE_A_DOZEN = 1500; // $15 for one

export function priceWarnings(p: Product): string[] {
  const out: string[] = [];
  const price = p.priceCents;
  if (!Number.isFinite(price) || price <= 0) return out;

  if (p.unit === "dozen") {
    if (price < DOZEN_LOOKS_LIKE_A_UNIT) {
      out.push(
        `¿Seguro? ${fmtCentsShort(price)} es el precio de la DOCENA entera, no de una medialuna.`
      );
    }
    const half = p.halfDozenPriceCents;
    if (typeof half === "number" && half > 0 && half >= price) {
      out.push(
        `La media docena (${fmtCentsShort(half)}) sale igual o más que la docena entera (${fmtCentsShort(price)}).`
      );
    }
  } else {
    if (price > UNIT_LOOKS_LIKE_A_DOZEN) {
      out.push(`¿Seguro? ${fmtCentsShort(price)} es el precio de UNA medialuna, no de la docena.`);
    }
    const dozen = p.dozenPriceCents;
    if (typeof dozen === "number" && dozen > 0 && dozen >= price * 12) {
      // Not cosmetic: lineTotalCents applies the dozen price without comparing
      // it against 12 singles, so the customer really is charged more.
      out.push(
        `La docena (${fmtCentsShort(dozen)}) sale igual o más que llevar 12 sueltas (${fmtCentsShort(price * 12)}). Al cliente no le conviene.`
      );
    }
  }

  return out;
}
