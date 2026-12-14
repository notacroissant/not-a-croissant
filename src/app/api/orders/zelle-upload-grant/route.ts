import { randomUUID } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { adminDb, roleOfUid, verifyBearer } from "@/lib/firebase/admin";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { checkShopper } from "@/lib/botProtection";
import { zelleGrantedReceiptPath } from "@/lib/zelleReceiptPath";
import type { Order } from "@/lib/types";

export const runtime = "nodejs";
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const EXT = /^(jpg|jpeg|png|webp)$/;
const headers = { "Cache-Control": "private, no-store" };

/** One grant is one immutable object, issued only when the order can accept a receipt. */
export async function POST(req: Request) {
  const user = await verifyBearer(req.headers.get("authorization"));
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401, headers });
  const role = await roleOfUid(user.uid);
  if (role !== "admin") {
    const blocked = await checkShopper();
    if (blocked) return blocked;
  }
  const ip = await rateLimit(`zelle-grant-ip:${clientIp(req)}`, 30, 3_600_000);
  if (!ip.ok) return tooManyRequests(ip.retryAfterSec);
  const uidBudget = await rateLimit(`zelle-grant-uid:${user.uid}`, 12, 3_600_000);
  if (!uidBudget.ok) return tooManyRequests(uidBudget.retryAfterSec);
  const bodySize = Number(req.headers.get("content-length") || 0);
  if (bodySize > 1024) return NextResponse.json({ error: "Solicitud demasiado larga" }, { status: 413, headers });
  const body = await req.text().then(s => s.length <= 1024 ? JSON.parse(s) : null).catch(() => null);
  const orderId = body?.orderId, extension = body?.extension;
  if (typeof orderId !== "string" || !ID.test(orderId) || typeof extension !== "string" || !EXT.test(extension)) {
    return NextResponse.json({ error: "Pedido o archivo inválido" }, { status: 400, headers });
  }
  const orderBudget = await rateLimit(`zelle-grant-order:${orderId}`, 6, 3_600_000);
  if (!orderBudget.ok) return tooManyRequests(orderBudget.retryAfterSec);
  const db = adminDb();
  const snap = await db.doc(`orders/${orderId}`).get();
  const order = snap.data() as Order | undefined;
  const permitted = order && order.paymentMethod === "zelle" && !order.cancelledAt && order.paymentStatus !== "refunded" &&
    (role === "admin" || (order.userId === user.uid && order.paymentStatus === "pending" && !order.zelleProofUrl &&
      (order.fulfillment !== "delivery" || !!order.confirmedDate)));
  if (!permitted) return NextResponse.json({ error: "Este pedido no admite un nuevo comprobante" }, { status: 403, headers });
  const uploadId = randomUUID();
  const fileName = `comprobante.${extension}`;
  const path = zelleGrantedReceiptPath(user.uid, orderId, uploadId, extension);
  await db.doc(`zelleUploadGrants/${uploadId}`).create({
    uid: user.uid, orderId, fileName,
    createdAt: Timestamp.now(), expiresAt: Timestamp.fromMillis(Date.now() + 10 * 60_000),
  });
  return NextResponse.json({ path }, { headers });
}
