import { NextResponse } from "next/server";
import { adminDb, verifyBearer } from "@/lib/firebase/admin";
import { rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { sendEmail, zelleProofReceivedEmail } from "@/lib/email";
import { sendAdminPush } from "@/lib/push";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";

/**
 * The customer marks their Zelle payment as sent and attaches the receipt photo
 * they already uploaded to Storage. Server-side so it can only touch the caller's
 * own order (orders are otherwise Admin-SDK-write-only).
 */
export async function POST(req: Request) {
  const decoded = await verifyBearer(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "No autenticado" }, { status: 401 });

  const rl = await rateLimit(`zelle-proof:${decoded.uid}`, 30, 60 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  let orderId = "";
  let url = "";
  try {
    ({ orderId, url } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  orderId = String(orderId ?? "").trim();
  url = String(url ?? "").trim();
  if (!orderId) return NextResponse.json({ error: "Falta orderId" }, { status: 400 });
  // Only accept a Firebase Storage URL (not an arbitrary link).
  let host = "";
  try {
    host = new URL(url).host;
  } catch {
    return NextResponse.json({ error: "Comprobante inválido" }, { status: 400 });
  }
  if (!/(^|\.)firebasestorage\.googleapis\.com$|(^|\.)storage\.googleapis\.com$|(^|\.)firebasestorage\.app$/.test(host)) {
    return NextResponse.json({ error: "Comprobante inválido" }, { status: 400 });
  }

  const ref = adminDb().doc(`orders/${orderId}`);
  const snap = await ref.get();
  if (!snap.exists) return NextResponse.json({ error: "Pedido no encontrado" }, { status: 404 });
  const order = { id: snap.id, ...(snap.data() as Omit<Order, "id">) };

  if (order.userId !== decoded.uid) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }
  if (order.paymentMethod !== "zelle") {
    return NextResponse.json({ error: "Este pedido no es de Zelle" }, { status: 400 });
  }

  await ref.update({ zelleProofUrl: url, zelleMarkedSentAt: Date.now() });

  if (order.customerEmail) {
    const mail = zelleProofReceivedEmail(order.orderNum, order.locale);
    void sendEmail({ to: order.customerEmail, ...mail });
  }

  void sendAdminPush(`🏦 Zelle por verificar ${order.orderNum}`, `${order.customerName} subió el comprobante`, {
    url: "/app/admin",
    type: "zelle",
  });

  return NextResponse.json({ ok: true });
}
