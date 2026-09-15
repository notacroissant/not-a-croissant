import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { stripe } from "@/lib/stripe";
import { stripePaymentDate } from "@/lib/stripePaymentDate";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Backfill dates only from explicit Stripe links. Never changes payment status or amount. */
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const limit = await rateLimit(`payment-dates:${actor.uid}`, 60, 3_600_000);
  if (!limit.ok) return tooManyRequests(limit.retryAfterSec);
  const body = await req.json().catch(() => null);
  if (!Array.isArray(body?.ids) || body.ids.length > 2 || !body.ids.every((id: unknown) => typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id))) return NextResponse.json({ error: "Pedidos inválidos" }, { status: 400 });
  let recovered = 0;
  for (const id of new Set<string>(body.ids)) {
    const ref = adminDb().doc(`orders/${id}`), snap = await ref.get(), order = snap.data();
    if (!order || order.paidAt || !["paid", "refunded"].includes(order.paymentStatus) || order.paymentDateCheckedAt > Date.now() - 86_400_000) continue;
    let paidAt: number | null = null;
    try {
      if (order.stripeInvoiceId) {
        const invoice = await stripe.invoices.retrieve(order.stripeInvoiceId, {}, { timeout: 5_000, maxNetworkRetries: 0 });
        if (invoice.id === order.stripeInvoiceId && invoice.status === "paid" && invoice.status_transitions?.paid_at && (!invoice.metadata?.orderId || invoice.metadata.orderId === id)) paidAt = invoice.status_transitions.paid_at * 1000;
      }
      if (!paidAt && order.stripePaymentIntentId) {
        const intent = await stripe.paymentIntents.retrieve(order.stripePaymentIntentId, {}, { timeout: 5_000, maxNetworkRetries: 0 });
        if (intent.status === "succeeded" && (!intent.metadata?.orderId || intent.metadata.orderId === id)) paidAt = await stripePaymentDate(intent);
      }
    } catch { /* A later attempt can retry; an unknown date stays visible. */ }
    const changed = await adminDb().runTransaction(async tx => {
      const current = (await tx.get(ref)).data();
      if (!current || current.paidAt || current.stripePaymentIntentId !== order.stripePaymentIntentId || current.stripeInvoiceId !== order.stripeInvoiceId) return false;
      tx.update(ref, { paymentDateCheckedAt: Date.now(), ...(paidAt ? { paidAt, paidAtSource: "stripe" } : {}) });
      return !!paidAt;
    });
    if (changed) recovered++;
  }
  return NextResponse.json({ ok: true, recovered });
}
