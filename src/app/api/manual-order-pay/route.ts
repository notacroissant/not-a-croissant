import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { manualOrderFromLink, ManualLinkError, safeManualOrderLinkOrigin } from "@/lib/manualOrderLink";
import { activeManualGrant } from "@/lib/manualLinkPolicy";
import { manualPaymentBlocker } from "@/lib/manualOrderPaymentPolicy";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { cancelPendingOrderIntent } from "@/lib/cancelPendingOrderIntent";
import { stripe } from "@/lib/stripe";
import { cardFeeFor } from "@/lib/fees";
import type { Order } from "@/lib/types";
import { hasOrderLinkVerification, orderLinkScope } from "@/lib/orderLinkVerification";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });
const conflict = () => json({ code: "PAYMENT_CHANGED" }, 409);

/** Changes the method of the verified order after cancelling any prior intent. */
export async function POST(req: Request) {
  if (!safeManualOrderLinkOrigin(req)) return json({ code: "FORBIDDEN" }, 403);
  if (Number(req.headers.get("content-length") || 0) > 2048) return json({ code: "INVALID" }, 413);
  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > 2048) return json({ code: "INVALID" }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return json({ code: "INVALID" }, 400); }
  if (!body || (body.method !== "zelle" && body.method !== "card")) return json({ code: "INVALID" }, 400);
  const limit = await rateLimit(`manual-pay-ip:${clientIp(req)}`, 40, 60 * 60_000);
  if (!limit.ok) return json({ code: "RATE_LIMIT" }, 429);
  let preparedIntentId: string | null = null;
  try {
    const verified = await manualOrderFromLink(body.orderId, body.token);
    const order = verified.order, method = body.method;
    if (!hasOrderLinkVerification(req, orderLinkScope("manual", order, verified.link.hash))) return json({ code: "VERIFICATION_REQUIRED" }, 403);
    if (manualPaymentBlocker(order)) return conflict();
    const orderLimit = await rateLimit(`manual-pay-order:${order.id}`, 20, 60 * 60_000);
    if (!orderLimit.ok) return json({ code: "RATE_LIMIT" }, 429);
    const db = adminDb(), ref = db.doc(`orders/${order.id}`);
    const priorFee = order.cardFeeCents ?? 0;
    const base = order.totalCents - priorFee;
    if (!Number.isSafeInteger(priorFee) || priorFee < 0 || !Number.isSafeInteger(base) || base <= 0) return conflict();
    // Stripe refuses cancellation if payment succeeded or is processing.
    if (order.stripePaymentIntentId && !await cancelPendingOrderIntent(order.id, order.stripePaymentIntentId)) return conflict();
    const config = method === "card" ? (await db.doc("config/store").get()).data() : null;
    const fee = method === "card" ? cardFeeFor(base, Number(config?.cardFeePct) || 0) : 0;
    const amount = base + fee;
    let clientSecret: string | null = null;
    if (method === "card") {
      const intent = await stripe.paymentIntents.create({
        amount, currency: "usd", payment_method_types: ["card"],
        metadata: { orderId: order.id, orderNum: order.orderNum, userId: order.userId },
        description: `Not a Croissant ${order.orderNum}`,
      });
      preparedIntentId = intent.id;
      clientSecret = intent.client_secret;
      if (!clientSecret) throw new Error("Missing payment secret");
    }
    const saved = await db.runTransaction(async tx => {
      const [snap, linkSnap] = await Promise.all([tx.get(ref), tx.get(db.doc(`manualOrderLinks/${order.id}`))]);
      const current = snap.data() as Order | undefined;
      if (!current || !activeManualGrant(linkSnap.data(), verified.link.hash, current) || manualPaymentBlocker(current) ||
        !hasOrderLinkVerification(req, orderLinkScope("manual", { ...current, id: order.id }, verified.link.hash)) ||
        current.stripePaymentIntentId !== order.stripePaymentIntentId || current.stripeInvoiceId !== order.stripeInvoiceId ||
        current.totalCents !== order.totalCents || current.cardFeeCents !== order.cardFeeCents ||
        current.confirmedDate !== order.confirmedDate || current.paymentMethod !== order.paymentMethod ||
        current.customerPhone !== order.customerPhone || current.paymentStatus !== order.paymentStatus) return false;
      tx.update(ref, { paymentMethod: method, paymentStatus: "pending", stripePaymentIntentId: preparedIntentId,
        totalCents: amount, cardFeeCents: fee, paymentEditedAt: Date.now() });
      return true;
    });
    if (!saved) {
      if (preparedIntentId) await stripe.paymentIntents.cancel(preparedIntentId);
      preparedIntentId = null;
      return conflict();
    }
    preparedIntentId = null;
    return json({ ok: true, method, totalCents: amount, cardFeeCents: fee, ...(clientSecret ? { clientSecret } : {}) });
  } catch (error) {
    // Unexposed intents cannot be confirmed. Discard after a rejected write.
    if (preparedIntentId) await stripe.paymentIntents.cancel(preparedIntentId).catch(() => {});
    return json({ code: error instanceof ManualLinkError ? "LINK_INVALID" : "PAYMENT_UNAVAILABLE" }, error instanceof ManualLinkError ? error.status : 502);
  }
}
