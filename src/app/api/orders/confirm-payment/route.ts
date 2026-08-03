import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { stripe } from "@/lib/stripe";
import { sendEmail, paymentConfirmedEmail } from "@/lib/email";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Payment safety net: the customer's browser calls this when it lands back on the
 * confirmation screen after paying. We ask STRIPE directly whether the order's
 * PaymentIntent succeeded and flip the order to "paid" — so a missed or delayed
 * webhook never leaves a genuinely-paid order stuck as "pending". Idempotent and
 * owner-only. The webhook remains the primary path; this only closes the gap.
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const rl = await rateLimit(`confirm-payment:${decoded.uid}`, 60, 60 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  let orderId = "";
  try {
    const body = await req.json();
    orderId = String(body.orderId ?? "").trim();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  if (order.userId !== decoded.uid) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  if (order.paymentStatus === "paid") return NextResponse.json({ ok: true, paid: true });
  // Nothing to reconcile (Zelle, or a delivery reservation not yet paid).
  if (!order.stripePaymentIntentId) return NextResponse.json({ ok: true, paid: false });

  let succeeded = false;
  try {
    const intent = await stripe.paymentIntents.retrieve(order.stripePaymentIntentId);
    succeeded = intent.status === "succeeded";
  } catch (e) {
    console.error("[confirm-payment] retrieve failed", e);
    return NextResponse.json({ error: "No se pudo verificar el pago" }, { status: 502 });
  }

  if (!succeeded) return NextResponse.json({ ok: true, paid: false });

  // Flip to paid only if still pending — so we (and not the webhook) send at most one email.
  const flipped = await adminDb().runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (!cur.exists || cur.data()?.paymentStatus === "paid") return false;
    tx.update(ref, { paymentStatus: "paid" });
    return true;
  });

  if (flipped) {
    const mail = paymentConfirmedEmail(order.orderNum, order.totalCents, order.locale);
    if (order.customerEmail) void sendEmail({ to: order.customerEmail, ...mail });
  }

  return NextResponse.json({ ok: true, paid: true });
}
