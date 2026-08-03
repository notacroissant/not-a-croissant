/**
 * Flat delivery fee in USD cents, added to delivery orders. Default $10; the
 * obrador can override it via `config/store.deliveryFeeCents`. Pickup pays no fee.
 */
export const DEFAULT_DELIVERY_FEE_CENTS = 1000;

/** Card surcharge for a base amount at `pct` percent (0 = disabled). */
export function cardFeeFor(baseCents: number, pct: number): number {
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  return Math.round((baseCents * Math.min(10, pct)) / 100);
}
