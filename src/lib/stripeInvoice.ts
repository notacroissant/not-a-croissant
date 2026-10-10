import "server-only";
import type Stripe from "stripe";
import { stripe } from "./stripe";

const REQUEST = { timeout: 5_000, maxNetworkRetries: 0 };

export type InvoicePaymentSource =
  | { source: "stripe"; paymentIntentId: string; amountPaidCents: number }
  | { source: "external"; paymentIntentId: null; amountPaidCents: number }
  | { source: "unknown"; paymentIntentId: null; reason: string };

const unknownPayment = (reason: string): InvoicePaymentSource => ({ source: "unknown", paymentIntentId: null, reason });

/**
 * Basil removed invoice.paid_out_of_band. A complete list of allocated paid
 * payments is required: a failed lookup must never become an "offline" refund.
 * https://docs.stripe.com/changelog/basil/2025-03-31/add-support-for-multiple-partial-payments-on-invoices
 */
export function classifyInvoicePayment(
  invoice: Stripe.Invoice,
  payments: Pick<Stripe.ApiList<Stripe.InvoicePayment>, "data" | "has_more">,
): InvoicePaymentSource {
  if (invoice.status !== "paid" || invoice.currency !== "usd" ||
    !Number.isSafeInteger(invoice.amount_paid) || invoice.amount_paid <= 0 || invoice.amount_remaining !== 0) {
    return unknownPayment("Revisa el estado, la moneda y el importe de la factura en Stripe antes de devolver dinero.");
  }
  if (payments.has_more !== false) return unknownPayment("La factura tiene más pagos de los que se pudieron comprobar. Revisa sus pagos en Stripe.");

  const intents = new Map<string, number>();
  for (const p of payments.data) {
    const invoiceId = typeof p.invoice === "string" ? p.invoice : p.invoice?.id;
    if (invoiceId !== invoice.id || p.status !== "paid" || p.currency !== invoice.currency ||
      !Number.isSafeInteger(p.amount_paid) || (p.amount_paid ?? 0) < 0) {
      return unknownPayment("Los pagos de la factura no coinciden con su importe o referencia. Compruébalos en Stripe.");
    }
    if (p.amount_paid === 0) continue;
    const intent = p.payment?.payment_intent;
    const id = typeof intent === "string" ? intent : intent?.id;
    if (p.payment?.type !== "payment_intent" || !id) {
      return unknownPayment("La factura usa un tipo de cobro que requiere revisión. Tramita su devolución en Stripe antes de cerrar el pedido.");
    }
    intents.set(id, (intents.get(id) ?? 0) + p.amount_paid!);
  }
  const onlineCents = [...intents.values()].reduce((a, b) => a + b, 0);
  // Explicit fields support old payloads and future API versions without
  // assuming that an absent paid_out_of_band flag means an online payment.
  const extra = invoice as Stripe.Invoice & { paid_out_of_band?: boolean; amount_paid_off_stripe?: number | null };
  const externalCents = extra.amount_paid_off_stripe;
  if (onlineCents > 0 && (extra.paid_out_of_band === true || (externalCents ?? 0) > 0 || onlineCents !== invoice.amount_paid)) {
    return unknownPayment("La factura combina pagos o importes que no se pueden devolver juntos. Revisa la parte cobrada por Stripe y la parte externa.");
  }
  if (onlineCents === invoice.amount_paid && intents.size === 1) {
    return { source: "stripe", paymentIntentId: [...intents.keys()][0], amountPaidCents: onlineCents };
  }
  if (intents.size > 1) return unknownPayment("La factura se pagó con varios cargos. Reembolsa los cargos correspondientes en Stripe y reconcilia el pedido.");
  if (onlineCents === 0 && extra.paid_out_of_band !== false &&
    (extra.paid_out_of_band === true || externalCents === invoice.amount_paid ||
      (externalCents == null && Number.isSafeInteger(invoice.amount_due) && invoice.amount_due > 0))) {
    return { source: "external", paymentIntentId: null, amountPaidCents: invoice.amount_paid };
  }
  return unknownPayment("No se pudo confirmar por dónde se pagó esta factura. Comprueba sus pagos en Stripe antes de reembolsar o cancelar.");
}

export async function invoicePaymentSourceOf(invoice: Stripe.Invoice): Promise<InvoicePaymentSource> {
  if (!invoice.id) return unknownPayment("La factura no tiene una referencia válida en Stripe.");
  try {
    const payments = await stripe.invoicePayments.list({ invoice: invoice.id, status: "paid", limit: 100 }, REQUEST);
    return classifyInvoicePayment(invoice, payments);
  } catch (e) {
    console.error("[stripe] no se pudieron comprobar los pagos de la factura", invoice.id, e);
    return unknownPayment("No se pudieron consultar los pagos en Stripe. Actualiza el pedido y vuelve a intentarlo; no se ha registrado ninguna devolución.");
  }
}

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
    const invoice = await stripe.invoices.retrieve(invoiceId, {}, REQUEST);
    const payment = await invoicePaymentSourceOf(invoice);
    return payment.source === "stripe" ? payment.paymentIntentId : null;
  } catch (e) {
    console.error("[stripe] no se pudo llegar al pago de la factura", invoiceId, e);
    return null;
  }
}


/** Lo que Stripe se quedó de una factura pagada, siguiendo el hilo hasta el cargo. */
export async function invoiceFeeOf(inv: Stripe.Invoice, knownPayment?: InvoicePaymentSource): Promise<number | null> {
  try {
    if (!inv.id) return null;
    const payment = knownPayment ?? await invoicePaymentSourceOf(inv);
    if (payment.source === "external") return 0;
    if (payment.source !== "stripe") return null;
    const pi = await stripe.paymentIntents.retrieve(payment.paymentIntentId, {}, REQUEST);
    // One intent can pay several invoices. Its entire fee cannot be charged to
    // each invoice; leave it for review rather than duplicating that expense.
    if (pi.status !== "succeeded" || pi.amount_received !== payment.amountPaidCents) return null;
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

