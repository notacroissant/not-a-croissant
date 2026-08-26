import type { PaymentStatus } from "./types";

/**
 * Which payment-status moves a Stripe webhook is allowed to make.
 *
 * Stripe retries and can deliver events out of order, so the webhook can't just
 * write whatever the latest event says: a `payment_failed` that arrives late
 * would mark an order the customer already paid as failed, and money would look
 * missing. A payment only ever moves FORWARD out of "pending" here; anything
 * else is a no-op. Refunds are recorded by /api/orders/refund, never by an event.
 */
export function webhookMayApply(current: PaymentStatus | undefined, next: "paid" | "failed"): boolean {
  // A brand-new/unknown state is treated as pending — the order was just created.
  const from = current ?? "pending";
  if (from === "paid" || from === "refunded") return false;
  // "failed" is not terminal: the customer can retry and succeed.
  if (from === "failed") return next === "paid";
  return from === "pending";
}

/**
 * ¿Cubre este cobro lo que cuesta el pedido?
 *
 * Nació de un agujero real: el webhook marcaba pagado por `metadata.orderId` sin
 * mirar CUÁNTO había entrado. Un cliente podía dejar sin pagar un pedido de $30,
 * pedir por teléfono veinte docenas más, y confirmar después el cobro viejo: el
 * pedido de $630 quedaba "pagado" con $30.
 *
 * Se compara al centavo y hacia arriba: el PaymentIntent se crea por el total
 * exacto (orders/route.ts), así que cobrar de menos sólo pasa si el pedido
 * cambió después de crearlo — que es justo el caso que hay que atrapar. Cobrar
 * de MÁS sí vale: puede ser un pedido que se editó a la baja después de pagar.
 */
export function cobroCubreElPedido(recibidoCents: unknown, totalCents: unknown): boolean {
  const recibido = Math.floor(Number(recibidoCents));
  const total = Math.floor(Number(totalCents));
  if (!Number.isFinite(recibido) || !Number.isFinite(total)) return false;
  // Un pedido de total 0 (todo descuento) no necesita cobro.
  if (total <= 0) return true;
  return recibido >= total;
}

/** Lo que falta por cobrar de un pedido cobrado de menos. Nunca negativo. */
export function faltaPorCobrar(recibidoCents: unknown, totalCents: unknown): number {
  const recibido = Math.max(0, Math.floor(Number(recibidoCents) || 0));
  const total = Math.max(0, Math.floor(Number(totalCents) || 0));
  return Math.max(0, total - recibido);
}
