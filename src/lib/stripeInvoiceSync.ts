import { queueOrderWhatsapp, dispatchOrderWhatsapp } from "./orderWhatsapp";
import { notifyAdminPayment } from "@/lib/paymentPush";
import { queueOrderEmail, dispatchOrderEmail } from "./orderEmailEvents";
import "server-only";
import type Stripe from "stripe";
import { adminDb } from "./firebase/admin";
import { stripe } from "./stripe";
import { invoiceFeeOf, invoicePaymentSourceOf } from "./stripeInvoice";
import { auditLog, type AuditActor } from "./audit";
import { cobroCubreElPedido, faltaPorCobrar, webhookMayApply } from "./payments";
import { prepareFirstPayment } from "./referralServer";
import type { Order } from "./types";
import { invoiceSnapshot } from "./paymentTerms";

const REQUEST = { timeout: 10_000, maxNetworkRetries: 0 };
const SYSTEM = { uid: "stripe", email: "" };
type SyncOptions = { orderId?: string; actor?: AuditActor; paymentFailed?: boolean };

/** Resolve only an explicit link, never an email/amount guess. */
async function orderFor(invoice: Stripe.Invoice, expectedId?: string) {
  const db = adminDb();
  const linked = await db.collection("orders").where("stripeInvoiceId", "==", invoice.id).limit(2).get();
  if (linked.size > 1) throw new Error("La factura está vinculada a más de un pedido");
  if (!linked.empty) {
    const ref = linked.docs[0].ref;
    if (expectedId && ref.id !== expectedId) return null;
    if (invoice.metadata?.orderId && invoice.metadata.orderId !== ref.id) throw new Error("La factura y el pedido tienen vínculos distintos");
    return ref;
  }
  if (expectedId) return null;
  const id = invoice.metadata?.orderId;
  if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return null;
  const ref = db.doc(`orders/${id}`);
  const snap = await ref.get();
  return snap.exists && (!snap.data()?.stripeInvoiceId || snap.data()?.stripeInvoiceId === invoice.id) ? ref : null;
}

/** Read the current Stripe object: delivered events can be old or arrive out of order. */
export async function syncStripeInvoice(invoiceId: string, options: SyncOptions = {}) {
  if (!/^in_[A-Za-z0-9]+$/.test(invoiceId)) throw new Error("Factura inválida");
  const startedAt = Date.now();
  const invoice = await stripe.invoices.retrieve(invoiceId, {}, REQUEST);
  if (invoice.id !== invoiceId) throw new Error("Stripe devolvió una factura distinta");
  const ref = await orderFor(invoice, options.orderId);
  if (!ref) return { matched: false, paid: false, invoiceId };
  const payment = invoice.status === "paid" ? await invoicePaymentSourceOf(invoice) : null;
  const result = await adminDb().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return null;
    const order = { ...snap.data(), id: snap.id } as Order;
    if (options.orderId && order.stripeInvoiceId !== invoice.id) return null;
    if (order.stripeInvoiceId && order.stripeInvoiceId !== invoice.id) return null;
    // An older fetch must not undo a newer synchronization, even across instances.
    if ((order.stripeInvoiceSyncStartedAt ?? 0) > startedAt) return null;
    if ((order.stripeInvoiceStatus === "paid" || order.stripeInvoiceStatus === "void") && invoice.status !== order.stripeInvoiceStatus) return null;
    if (invoice.status === "paid" && invoice.currency === "usd" && Number.isSafeInteger(invoice.amount_paid) && invoice.amount_paid > 0 && invoice.amount_remaining === 0) {
      const paidAt = invoice.status_transitions?.paid_at;
      const applyFirstPayment = await prepareFirstPayment(tx, order, {
        amountCents: invoice.amount_paid,
        paidAt: typeof paidAt === "number" && paidAt > 0 ? paidAt * 1000 : null,
        source: payment?.source === "external" ? "manual" : "stripe",
      });
      applyFirstPayment();
    }
    const patch: Record<string, unknown> = {
      ...invoiceSnapshot(invoice, order.totalCents),
      stripeInvoiceId: invoice.id,
      stripeInvoiceStatus: invoice.status,
      stripeInvoiceUrl: invoice.hosted_invoice_url ?? order.stripeInvoiceUrl ?? null,
      stripeInvoiceCheckedAt: Date.now(),
      stripeInvoiceSyncStartedAt: startedAt,
      stripeInvoicePaymentSource: payment?.source ?? null,
      stripeInvoicePaymentIntentId: payment?.paymentIntentId ?? null,
    };
    if (payment?.source === "external") patch.stripeFeeCents = 0;
    let review: string | null = null;
    if (invoice.status === "paid") {
      if (order.cancelledAt || order.paymentStatus === "refunded") {
        // Refunding a charge does not reopen its invoice. Recover metadata on
        // an already-known paid/refunded invoice without flagging a new payment.
        review = order.paymentStatus === "refunded" && order.stripeInvoiceStatus === "paid"
          ? (payment?.source === "unknown" ? payment.reason : null)
          : "La factura figura pagada en Stripe, pero el pedido está cancelado o reembolsado. Revisa este caso.";
      } else if (invoice.currency !== "usd" || !Number.isSafeInteger(invoice.amount_paid) || invoice.amount_remaining !== 0) {
        review = "Revisa la moneda y el importe cobrado de esta factura antes de confirmar el pedido.";
      } else if (!cobroCubreElPedido(invoice.amount_paid, order.totalCents) && order.paymentStatus !== "paid") {
        patch.balanceDueCents = faltaPorCobrar(invoice.amount_paid, order.totalCents);
        review = "La factura está pagada, pero su importe no cubre el total actual del pedido.";
      } else {
        const paidAt = invoice.status_transitions?.paid_at;
        if (!order.paidAt && typeof paidAt === "number" && paidAt > 0) patch.paidAt = paidAt * 1000;
        if (payment?.source === "stripe" || payment?.source === "external") {
          patch.paidAtSource = payment.source === "stripe" ? "stripe" : "manual";
          if (typeof order.chargedCents !== "number") patch.chargedCents = invoice.amount_paid;
        }
        if (payment?.source === "unknown") review = payment.reason;
        if (webhookMayApply(order.paymentStatus, "paid")) {
          patch.paymentStatus = "paid";
          patch.balanceDueCents = 0;
          queueOrderEmail(tx, order, "payment-confirmed");
        }
      }
    } else if (options.paymentFailed && invoice.status === "open" && !order.cancelledAt && webhookMayApply(order.paymentStatus, "failed")) {
      patch.paymentStatus = "failed";
    }
    patch.stripeInvoiceSyncReview = review;
    tx.update(ref, patch);
    queueOrderWhatsapp(tx, order, { ...order, ...patch } as Order);
    return { order, patch, review, changed: patch.paymentStatus === "paid" || order.stripeInvoiceStatus !== invoice.status || order.stripeInvoicePaymentSource !== patch.stripeInvoicePaymentSource || (order.stripeInvoiceSyncReview ?? null) !== review };
  });
  if (!result) return { matched: true, paid: false, invoiceId, superseded: true };
  await dispatchOrderWhatsapp(ref.id);
  if (result.changed) await auditLog({
    action: "order.invoice.sync", actor: options.actor ?? SYSTEM,
    summary: `Actualizó desde Stripe la factura del pedido ${result.order.orderNum}: ${invoice.status === "paid" ? "pagada" : invoice.status}${result.review ? " · requiere revisión" : ""}`,
    meta: { orderId: ref.id, invoiceId, invoiceStatus: invoice.status, amountPaidCents: invoice.amount_paid, paymentStatus: result.patch.paymentStatus ?? result.order.paymentStatus, paymentSource: payment?.source ?? null, review: result.review },
    flagged: !!result.review,
  });
  // Persist the paid status first. Reading a fee must never hold up reconciliation.
  if (invoice.status === "paid" && payment?.source === "stripe" && typeof result.order.stripeFeeCents !== "number") {
    const fee = await invoiceFeeOf(invoice, payment);
    if (fee !== null) await adminDb().runTransaction(async tx => {
      const current = await tx.get(ref);
      if (current.data()?.stripeInvoiceId === invoiceId && current.data()?.stripeInvoicePaymentSource === "stripe" && typeof current.data()?.stripeFeeCents !== "number") tx.update(ref, { stripeFeeCents: fee });
    });
  }
  if ((result.patch.paymentStatus ?? result.order.paymentStatus) === "paid") await dispatchOrderEmail(ref.id, "payment-confirmed");
  if (result.patch.paymentStatus === "paid") await notifyAdminPayment(ref.id);
  return { matched: true, paid: (result.patch.paymentStatus ?? result.order.paymentStatus) === "paid", invoiceId, invoiceStatus: invoice.status, review: result.review };
}

/** Invoiced PaymentIntents do not necessarily carry the invoice's order metadata. */
export async function syncInvoiceForPaymentIntent(paymentIntentId: string) {
  const payments = await stripe.invoicePayments.list({ payment: { type: "payment_intent", payment_intent: paymentIntentId }, limit: 100 }, REQUEST);
  const ids = [...new Set(payments.data.map(p => typeof p.invoice === "string" ? p.invoice : p.invoice.id).filter((id): id is string => !!id))];
  for (const id of ids) await syncStripeInvoice(id);
  return ids.length > 0;
}


