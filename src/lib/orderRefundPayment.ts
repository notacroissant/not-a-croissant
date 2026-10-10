import "server-only";
import { stripe } from "./stripe";
import { invoicePaymentSourceOf } from "./stripeInvoice";
import { chargedCentsOf } from "./orderEdit";
import type { Order } from "./types";

type RefundPayment =
  | { source: "stripe"; paymentIntentId: string }
  | { source: "external"; paymentIntentId: null }
  | { source: "unknown"; paymentIntentId: null; error: string };

const REQUEST = { timeout: 5_000, maxNetworkRetries: 0 };
const blocked = (error: string): RefundPayment => ({ source: "unknown", paymentIntentId: null, error });

/** Resolve the actual charge immediately before a refund, including old orders
 * with no saved settlement source. This function only reads Stripe. */
export async function refundPaymentFor(order: Order): Promise<RefundPayment> {
  try {
    let intentId = order.stripePaymentIntentId;
    if (order.stripeInvoiceId && order.stripeInvoiceStatus !== "void") {
      const invoice = await stripe.invoices.retrieve(order.stripeInvoiceId, {}, REQUEST);
      if (invoice.id !== order.stripeInvoiceId || (invoice.metadata?.orderId && invoice.metadata.orderId !== order.id)) {
        return blocked("La factura no corresponde a este pedido. Revisa el vínculo en Stripe antes de devolver dinero.");
      }
      const payment = await invoicePaymentSourceOf(invoice);
      if (payment.source === "unknown") return blocked(payment.reason);
      if (chargedCentsOf(order) > payment.amountPaidCents) {
        return blocked("El importe registrado en el pedido supera el pago de la factura. Reconcilia el importe en Stripe antes de devolver dinero.");
      }
      if (intentId && intentId !== payment.paymentIntentId) {
        return blocked("El pedido tiene referencias de cobro distintas. Revisa la factura y el pago con tarjeta antes de devolver dinero.");
      }
      if (payment.source === "external") return payment;
      intentId = payment.paymentIntentId;
    }
    if (!intentId) return { source: "external", paymentIntentId: null };
    const intent = await stripe.paymentIntents.retrieve(intentId, {}, REQUEST);
    if (intent.id !== intentId || intent.status !== "succeeded" || intent.currency !== "usd" ||
      !Number.isSafeInteger(intent.amount_received) || intent.amount_received < chargedCentsOf(order)) {
      return blocked("No se pudo confirmar un cargo de Stripe que cubra este pedido. Comprueba su pago en Stripe antes de reembolsar o cancelar.");
    }
    if (intent.metadata?.orderId && intent.metadata.orderId !== order.id) {
      return blocked("El cargo de Stripe pertenece a otro pedido. Revisa la referencia antes de devolver dinero.");
    }
    return { source: "stripe", paymentIntentId: intentId };
  } catch (e) {
    console.error("[refund] no se pudo verificar el origen del pago", order.id, e);
    return blocked("No se pudo comprobar el pago en Stripe. Actualiza el pedido y vuelve a intentarlo; no se ha registrado ninguna devolución.");
  }
}

/** Ignore display-only updates, but never refund a different payment snapshot. */
export function sameRefundPayment(a: Order, b: Order): boolean {
  return a.paymentStatus === b.paymentStatus && a.paymentMethod === b.paymentMethod &&
    a.cancelledAt === b.cancelledAt && a.stripePaymentIntentId === b.stripePaymentIntentId &&
    a.stripeInvoiceId === b.stripeInvoiceId && a.stripeInvoiceStatus === b.stripeInvoiceStatus &&
    chargedCentsOf(a) === chargedCentsOf(b);
}
