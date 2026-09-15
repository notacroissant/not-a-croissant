import "server-only";
import type Stripe from "stripe";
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
    const pagos = await stripe.invoicePayments.list({ invoice: invoiceId, status: "paid", limit: 1 }, { timeout: 5_000, maxNetworkRetries: 0 });
    const pago = pagos.data[0]?.payment;
    const piId = typeof pago?.payment_intent === "string" ? pago.payment_intent : pago?.payment_intent?.id;
    return piId ?? null;
  } catch (e) {
    console.error("[stripe] no se pudo llegar al pago de la factura", invoiceId, e);
    return null;
  }
}


/** Lo que Stripe se quedó de una factura pagada, siguiendo el hilo hasta el cargo. */
export async function invoiceFeeOf(inv: Stripe.Invoice): Promise<number | null> {
  try {
    if (!inv.id) return null;
    const piId = await paymentIntentDeFactura(inv.id);
    if (!piId) return null;
    const pi = await stripe.paymentIntents.retrieve(piId, {}, { timeout: 5_000, maxNetworkRetries: 0 });
    return await stripeFeeOf(pi);
  } catch (e) {
    console.error("[webhook] no se pudo leer la comisión de la factura", e);
    return null;
  }
}

/**
 * The exact cents Stripe kept on this charge, read off the balance transaction.
 * Best-effort: the panel estimates 2.9% + 30¢ when this comes back null, so a
 * failure here must never block marking the order paid.
 */
export async function stripeFeeOf(pi: Stripe.PaymentIntent): Promise<number | null> {
  try {
    const chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id;
    if (!chargeId) return null;
    const charge = await stripe.charges.retrieve(chargeId, { expand: ["balance_transaction"] }, { timeout: 5_000, maxNetworkRetries: 0 });
    const bt = charge.balance_transaction;
    if (!bt || typeof bt === "string") return null;
    return typeof bt.fee === "number" ? bt.fee : null;
  } catch (e) {
    console.error("[webhook] could not read Stripe fee", e);
    return null;
  }
}

