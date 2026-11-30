import { queueOrderWhatsapp, dispatchOrderWhatsapp } from "@/lib/orderWhatsapp";
import { notifyAdminPayment } from "@/lib/paymentPush";
import { sincronizarEntregaEnSegundoPlano } from "@/lib/gcal";
import { queueOrderEmail, dispatchOrderEmail } from "@/lib/orderEmailEvents";
import { sendOrderNotification } from "@/lib/orderNotifications";
import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { fmtCents } from "@/lib/format";
import { prepareFirstPayment } from "@/lib/referralServer";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";

/**
 * Admin confirms an incoming Zelle transfer after checking the bank account.
 * Admin-only; sets paymentStatus → "paid" and emails the customer a confirmation.
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const db = adminDb();
  const roleSnap = await db.doc(`users/${decoded.uid}`).get();
  const role = roleSnap.exists ? (roleSnap.data()?.role as string) : "customer";
  if (role !== "admin") {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }

  let orderId: string;
  let paid = true;
  let bankConfirmed: boolean;
  let expectedTotalCents: unknown;
  let proofRevision: unknown;
  try {
    const body = await req.json();
    orderId = String(body.orderId ?? "").trim();
    // Optional: allow un-verifying (back to pending) if the admin made a mistake.
    if (body.paid === false) paid = false;
    bankConfirmed = body.bankConfirmed === true;
    expectedTotalCents = body.expectedTotalCents;
    proofRevision = body.proofRevision;
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(orderId)) return NextResponse.json({ error: "Pedido inválido" }, { status: 400 });
  if (paid && (!bankConfirmed || !Number.isSafeInteger(expectedTotalCents))) {
    return NextResponse.json({ error: "Confirma el ingreso en tu banco desde la versión actual del panel. Recarga la página." }, { status: 400 });
  }

  const ref = db.doc(`orders/${orderId}`);
  const result = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { error: "Pedido no encontrado", status: 404 } as const;
    const order = { ...snap.data(), id: snap.id } as Order;
    if (order.paymentMethod !== "zelle" || order.stripeInvoiceStatus === "paid") {
      return { error: "Esta confirmación es sólo para Zelle. Los pagos de Stripe se verifican con Stripe.", status: 409 } as const;
    }
    if (order.paymentStatus === "refunded" || (paid && order.cancelledAt)) {
      return { error: "El pedido está cancelado o reembolsado; no se puede confirmar este pago.", status: 409 } as const;
    }
    if (paid && (expectedTotalCents !== order.totalCents || (proofRevision ?? null) !== (order.zelleProofRevision ?? null))) {
      return { error: "El importe o el recibo cambió mientras lo revisabas. Revisa el pedido actualizado antes de confirmar.", status: 409 } as const;
    }
    const target = paid ? "paid" : "pending";
    const changed = order.paymentStatus !== target;
    const verifiedNow = paid && !order.whatsappBankVerifiedAt;
    const paidAt = paid ? order.paidAt || Date.now() : null;
    if (order.paymentStatus === "paid" || (paid && changed)) {
      // Preserve payment history from older orders before an admin can remove
      // their paid status/date. A reversal never restores first-payment status.
      const evidence = order.paymentStatus === "paid"
        ? { amountCents: order.chargedCents ?? order.totalCents, paidAt: order.paidAt, source: "legacy" as const }
        : { amountCents: order.totalCents, paidAt, source: "manual" as const };
      const applyFirstPayment = await prepareFirstPayment(tx, order, evidence);
      applyFirstPayment();
    }
    if (changed || verifiedNow) {
      const patch = { paymentStatus: target, paidAt, paidAtSource: paid ? "manual" : null, whatsappBankVerifiedAt: paid ? paidAt : null, ...(paid ? { balanceDueCents: null } : {}) };
      tx.update(ref, patch);
      queueOrderWhatsapp(tx, order, { ...order, ...patch } as Order);
    }
    if (paid && changed) queueOrderEmail(tx, order, "payment-confirmed");
    return { order, changed, verifiedNow } as const;
  });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  const { order, changed, verifiedNow } = result;
  if (!paid && changed && order.fulfillment === "delivery") sincronizarEntregaEnSegundoPlano(order);
  if (paid) await dispatchOrderEmail(order.id, "payment-confirmed");
  if (paid) await dispatchOrderWhatsapp(order.id);
  if (!changed && !verifiedNow) return NextResponse.json({ ok: true, paymentStatus: order.paymentStatus, hadProof: !!order.zelleProofUrl });

  // Email the customer only on the pending → paid transition.
  if (paid && changed) await notifyAdminPayment(order.id);
  if (paid && changed) await sendOrderNotification(order.id, "payment-confirmed");

  // Marking an order paid without a Zelle receipt on file is the riskiest thing
  // the panel allows — flag it so the owner can double-check it later.
  const hadProof = Boolean(order.zelleProofUrl);
  await auditLog({
    action: paid ? "payment.verify" : "payment.unverify",
    actor: actorFrom(decoded),
    summary: paid
      ? `Confirmó en el banco el ingreso Zelle del pedido ${order.orderNum} (${fmtCents(order.totalCents)}) ${hadProof ? "con comprobante adjunto" : "sin comprobante adjunto"}`
      : `Revirtió a pendiente el pedido ${order.orderNum}`,
    meta: {
      orderId,
      orderNum: order.orderNum,
      totalCents: order.totalCents,
      hadProof, bankConfirmed: paid && bankConfirmed, receiptWarnings: order.zelleProofWarnings ?? [],
      paymentMethod: order.paymentMethod,
    },
    // Un-verifying is always worth a second look; verifying only when there's no proof.
    flagged: !paid || !hadProof || !!order.zelleProofWarnings?.length,
  });

  return NextResponse.json({ ok: true, paymentStatus: paid ? "paid" : "pending", hadProof });
}



