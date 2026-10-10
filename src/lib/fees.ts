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

/**
 * Stripe's standard US online rate: 2.9% + 30¢ per successful charge. Stripe
 * keeps it before depositing, so it never shows up as an expense you can log —
 * without subtracting it the net profit reads higher than what reaches the bank.
 */
export const STRIPE_PCT = 2.9;
export const STRIPE_FIXED_CENTS = 30;

/** Estimated Stripe fee for a charge of `amountCents`. */
export function stripeFeeFor(amountCents: number): number {
  if (!Number.isFinite(amountCents) || amountCents <= 0) return 0;
  return Math.round((amountCents * STRIPE_PCT) / 100) + STRIPE_FIXED_CENTS;
}

/** Payment methods that settle through Stripe (Zelle and cash cost nothing). */
const STRIPE_METHODS = new Set(["card", "apple", "google"]);

/**
 * What Stripe kept on one order: the real fee when the webhook managed to read
 * it off the balance transaction, otherwise the estimate. Unpaid, cancelled and
 * offline orders return 0.
 */
export function orderStripeFeeCents(o: {
  paymentMethod?: string;
  paymentStatus?: string;
  totalCents?: number;
  cancelledAt?: number | null;
  stripeFeeCents?: number | null;
  stripeInvoiceId?: string | null;
  stripeInvoiceStatus?: string | null;
  stripeInvoicePaymentSource?: "stripe" | "external" | "unknown" | null;
}): number {
  if (o.cancelledAt) return 0;
  if (o.paymentStatus !== "paid") return 0;
  // Una comisión REAL leída de Stripe manda sobre el método que diga el pedido.
  //
  // Esto importa desde que se puede facturar por Stripe: un pedido manual
  // cargado como "efectivo" o "Zelle" al que luego se le manda una factura sí
  // paga comisión, y Stripe nos dice cuánta. Mirando sólo el método nominal,
  // esa comisión no se restaba de la ganancia neta y el mes se veía mejor de lo
  // que de verdad llegó al banco — que es justo el error que esta función
  // existe para evitar.
  const hasInvoice = !!o.stripeInvoiceId && o.stripeInvoiceStatus !== "void";
  if (hasInvoice && o.stripeInvoicePaymentSource === "external") return 0;
  if (typeof o.stripeFeeCents === "number" && Number.isFinite(o.stripeFeeCents) && o.stripeFeeCents >= 0) return o.stripeFeeCents;
  if (hasInvoice ? o.stripeInvoicePaymentSource !== "stripe" : !STRIPE_METHODS.has(o.paymentMethod ?? "")) return 0;
  // Sin comisión real, sólo se estima lo que se sabe estimar: una tarjeta. Una
  // transferencia bancaria cuesta otra cosa, y adivinarla sería inventar.
  return stripeFeeFor(o.totalCents ?? 0);
}

/** Total Stripe fees across a list of orders. */
export function totalStripeFeeCents(orders: Parameters<typeof orderStripeFeeCents>[0][]): number {
  return orders.reduce((a, o) => a + orderStripeFeeCents(o), 0);
}
