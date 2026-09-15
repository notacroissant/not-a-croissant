import { NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/firebase/admin";
import { auditLog, actorFrom } from "@/lib/audit";
import { lecturaActiva } from "@/lib/vision";
import { attachReceipt, prepareReceiptReview, processReceipt, receiptHash, receiptId, receiptUrl, ZelleProofError } from "@/lib/zelleProofServer";

export const runtime = "nodejs";

/** Admin and customer uploads use the same amount comparison and tip automation. */
export async function POST(req: Request) {
  const decoded = await verifyAdmin(req.headers.get("authorization"));
  if (!decoded) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  let body: Record<string, unknown>;
  try {
    body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
  } catch { return NextResponse.json({ error: "JSON inválido" }, { status: 400 }); }

  try {
    const orderId = receiptId(body.orderId);
    const actor = actorFrom(decoded);
    if (body.revisar === true) {
      const read = await prepareReceiptReview(orderId);
      if (!lecturaActiva()) return NextResponse.json({ error: "La lectura de comprobantes está apagada (VISION_OCR=off)." }, { status: 409 });
      const result = await processReceipt(read, actor);
      if (!result.superseded) await auditLog({
        action: "order.zelle-proof.revisar", actor,
        summary: `Volvió a leer el comprobante del pedido ${orderId}: ${result.estado}`,
        meta: { orderId, estado: result.estado }, flagged: false,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    const quitar = body.url === null || body.url === "";
    const url = quitar ? null : receiptUrl(body.url, decoded.uid, orderId);
    const { order, read } = await attachReceipt(orderId, url, receiptHash(body.sha256));
    await auditLog({
      action: "order.zelle-proof", actor,
      summary: `${quitar ? "Quitó" : "Adjuntó"} el comprobante de Zelle del pedido ${order.orderNum}`,
      meta: { orderId, orderNum: order.orderNum, quitar, previousAutomaticTipCents: order.tipSource === "zelle-receipt" ? order.tipCents ?? 0 : 0 }, flagged: true,
    });
    const result = read ? await processReceipt(read, actor) : {};
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof ZelleProofError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("[zelle-proof] no se pudo guardar el comprobante", error);
    return NextResponse.json({ error: "No se pudo guardar el comprobante. Intenta de nuevo." }, { status: 500 });
  }
}
