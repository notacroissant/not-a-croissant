import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { adminBucket, adminDb } from "@/lib/firebase/admin";
import { manualOrderFromLink, ManualLinkError, safeManualOrderLinkOrigin } from "@/lib/manualOrderLink";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";
import { processReceipt, ZelleProofError } from "@/lib/zelleProofServer";
import { attachManualOrderReceipt } from "@/lib/manualOrderReceipt";
import { sendAdminPush } from "@/lib/push";
import { auditLog } from "@/lib/audit";
import { hasOrderLinkVerification, orderLinkJson, orderLinkScope } from "@/lib/orderLinkVerification";

export const runtime = "nodejs";
export const maxDuration = 60;
const LIMIT = 4 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
function validImage(buf: Buffer, type: string) {
  if (type === "image/jpeg") return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (type === "image/png") return buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (type === "image/webp") return buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
  return false;
}

export async function POST(req: Request) {
  if (!safeManualOrderLinkOrigin(req)) return NextResponse.json({ error: "Origen no autorizado" }, { status: 403 });
  if (Number(req.headers.get("content-length") || 0) > LIMIT + 32_768) return NextResponse.json({ error: "La foto es demasiado grande." }, { status: 413 });
  const rl = await rateLimit(`manual-proof:${clientIp(req)}`, 12, 60 * 60_000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);
  try {
    const form = await req.formData();
    const id = form.get("orderId"), token = form.get("token"), incoming = form.get("file");
    const verified = await manualOrderFromLink(id, token);
    const order = verified.order;
    if (!hasOrderLinkVerification(req, orderLinkScope("manual", order, verified.link.hash))) return orderLinkJson({ code: "VERIFICATION_REQUIRED" }, 403);
    if (order.paymentMethod !== "zelle" || order.paymentStatus !== "pending" || order.zelleProofUrl) {
      return NextResponse.json({ error: "Este pedido no admite otro comprobante. Contacta con el obrador para corregirlo." }, { status: 409 });
    }
    if (!(incoming instanceof File) || !TYPES[incoming.type] || incoming.size < 100 || incoming.size > LIMIT) {
      return NextResponse.json({ error: "Sube una foto JPG, PNG o WebP de hasta 4 MB." }, { status: 400 });
    }
    const bytes = Buffer.from(await incoming.arrayBuffer());
    if (!validImage(bytes, incoming.type)) return NextResponse.json({ error: "El archivo no es una imagen válida." }, { status: 400 });
    const revision = randomUUID(), downloadToken = randomUUID(), bucket = adminBucket();
    const object = `zelle-proofs/manual/${String(id)}--${revision}/comprobante.${TYPES[incoming.type]}`;
    const file = bucket.file(object);
    await file.save(bytes, { resumable: false, contentType: incoming.type,
      metadata: { metadata: { firebaseStorageDownloadTokens: downloadToken }, cacheControl: "private, no-store" } });
    const url = `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(bucket.name)}/o/${encodeURIComponent(object)}?alt=media&token=${downloadToken}`;
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    let attached;
    try {
      attached = await attachManualOrderReceipt(String(id), verified.link.hash, url, sha256, req);
    } catch (err) {
      // Never delete a possibly committed receipt after an uncertain network result.
      // Delete only this request's unreferenced object; a failed read keeps it intact.
      await adminDb().doc(`orders/${String(id)}`).get().then(async snap => {
        if (snap.data()?.zelleProofUrl !== url) await file.delete();
      }).catch(() => {});
      throw err;
    }
    const actor = { uid: "manual-link", email: "customer-submitted-link" };
    // A saved receipt must not appear failed because optional OCR/push is unavailable.
    await processReceipt(attached.read, actor).catch(() => {});
    await auditLog({ action: "order.zelle-proof", actor,
      summary: `El cliente adjuntó el comprobante de Zelle del pedido manual ${attached.order.orderNum}`,
      meta: { orderId: String(id), via: "customer-manual-link" }, flagged: false }).catch(() => {});
    await sendAdminPush(`Comprobante recibido ${attached.order.orderNum}`, "Pedido manual · Zelle por revisar", { url: "/app/admin", type: "zelle" }).catch(() => {});
    return NextResponse.json({ ok: true, pendingReview: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return NextResponse.json({ error: err instanceof ManualLinkError || err instanceof ZelleProofError ? err.message : "No se pudo subir la foto." },
      { status: err instanceof ManualLinkError || err instanceof ZelleProofError ? err.status : 500, headers: { "Cache-Control": "no-store" } });
  }
}
