import { NextResponse } from "next/server";
import { adminDb, verifyAdmin } from "@/lib/firebase/admin";
import { actorFrom } from "@/lib/audit";
import { createPrepaidPlan, prepaidAttempt, prepaidReplay, prepaidSourceFingerprint, PrepaidPlanError } from "@/lib/prepaidPlanServer";

export const runtime = "nodejs";

/** Keep the existing first order and its receipt; allocate one confirmed payment across the series. */
export async function POST(req: Request) {
  const actor = await verifyAdmin(req.headers.get("authorization"));
  if (!actor) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  try {
    const body = await req.json();
    if (!body || typeof body.orderId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(body.orderId) || body.confirmPayment !== true) throw new PrepaidPlanError("Selecciona el pedido y confirma el pago completo.");
    // Validate and replay the original request before reading a now-converted source.
    const attempt = prepaidAttempt({ prepaid: body.prepaid, paid: true, paymentMethod: body.paymentMethod, date: body.date, orderId: body.orderId, expectedTotalCents: body.expectedTotalCents, expectedTipCents: body.expectedTipCents }, actor.uid);
    if (!attempt) throw new PrepaidPlanError("Faltan las semanas y los datos del pago.");
    const replay = await prepaidReplay(attempt);
    if (replay) return NextResponse.json(replay);
    const db = adminDb();
    const source = (await db.doc(`orders/${body.orderId}`).get()).data();
    if (!source) throw new PrepaidPlanError("Pedido no encontrado.", 404);
    if (source.prepaidPlan) throw new PrepaidPlanError("Este pedido ya pertenece a un paquete. Abre sus entregas vinculadas.", 409);
    if (source.cancelledAt || source.paymentStatus === "refunded" || source.refundedCents || source.refundOperation) throw new PrepaidPlanError("Revisa la cancelación o el reembolso antes de crear entregas.");
    if (!["zelle", "cash"].includes(source.paymentMethod) || source.stripePaymentIntentId || source.stripeInvoiceId || source.stripeInvoicePaymentIntentId) throw new PrepaidPlanError("Esta opción requiere un pedido con pago por Zelle o efectivo sin factura de tarjeta vinculada.");
    if (source.paymentMethod !== body.paymentMethod || source.totalCents !== body.expectedTotalCents || (source.tipCents || 0) !== body.expectedTipCents || (source.confirmedDate || source.pickupDate) !== body.date) throw new PrepaidPlanError("El pedido cambió. Revisa su importe y fecha antes de continuar.", 409);
    if (!Array.isArray(source.items) || !source.items.length || source.items.some((item: { promotionGift?: boolean }) => item.promotionGift)) throw new PrepaidPlanError("Revisa los productos: los regalos promocionales no se repiten automáticamente.");
    if (source.paymentStatus === "paid" && source.paidAt !== attempt.paidAt) throw new PrepaidPlanError("Conserva la fecha del pago ya registrado.");
    const first: Record<string, unknown> = {};
    // Copy business details only: new deliveries must not inherit receipt, refund, invoice, or delivery completion state.
    for (const key of ["orderNum", "userId", "wholesale", "customerName", "customerEmail", "customerPhone", "customerPhoneE164", "items", "fulfillment", "timeSlot", "confirmedTimeSlot", "address", "deliveryFeeCents", "totalCents", "dozens", "paymentMethod", "notes", "discountCents", "discountReason"]) if (source[key] !== undefined) first[key] = source[key];
    Object.assign(first, { source: "manual", status: 0, pickupDate: body.date, confirmedDate: body.date, dateConfirmedAt: Date.now(), createdAt: Date.now(), cancelledAt: null, stripePaymentIntentId: null, zelleProofUrl: null });
    const cfg = (await db.doc("config/store").get()).data() || {};
    const previousPayment = { paymentStatus: source.paymentStatus ?? null, chargedCents: source.chargedCents ?? null, tipCents: source.tipCents ?? 0, paidAt: source.paidAt ?? null };
    return NextResponse.json(await createPrepaidPlan(attempt, first, body.orderId, cfg, actorFrom(actor), { fingerprint: prepaidSourceFingerprint(source), previousPayment }));
  } catch (error) {
    if (error instanceof PrepaidPlanError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error instanceof SyntaxError) return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
    throw error;
  }
}
