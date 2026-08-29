import "server-only";
import { stripe } from "./stripe";

/**
 * El PaymentIntent que hay detrás de una factura de Stripe pagada.
 *
 * En esta versión de la API el cargo no cuelga de la factura: se llega por el
 * pago y de ahí al PaymentIntent. Vive aquí porque hacen falta dos cosas
 * distintas de ese mismo hilo —la comisión que se quedó Stripe (el webhook) y
 * poder REEMBOLSAR (la ruta de reembolso)— y tenerlo escrito dos veces era
 * justo lo que faltaba: la ruta de reembolso no lo tenía, así que un pedido
 * mayorista cobrado por factura se marcaba «reembolsado» sin devolver un
 * centavo, y encima se le prometía al cliente por correo.
 */
export async function paymentIntentDeFactura(invoiceId: string | null | undefined): Promise<string | null> {
  if (!invoiceId) return null;
  try {
    const pagos = await stripe.invoicePayments.list({ invoice: invoiceId, limit: 1 });
    const pago = pagos.data[0]?.payment;
    const piId = typeof pago?.payment_intent === "string" ? pago.payment_intent : pago?.payment_intent?.id;
    return piId ?? null;
  } catch (e) {
    console.error("[stripe] no se pudo llegar al pago de la factura", invoiceId, e);
    return null;
  }
}
