import "server-only";
import { randomUUID } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { auditLog, type AuditActor } from "./audit";
import { admitePropinaAutomatica, montoGuardable, revisarComprobante } from "./comprobante";
import { esImagenDeCasa } from "./imageHost";
import { topeDePropina } from "./orderPayment";
import { textoDeImagen } from "./vision";
import { receiptWarnings } from "./zelleReview";
import type { Order } from "./types";

export class ZelleProofError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export interface ReceiptRead {
  orderId: string;
  url: string;
  revision: string;
  sha256: string | null;
}

export function receiptId(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) throw new ZelleProofError("Pedido inválido.", 400);
  return value;
}

export function receiptHash(value: unknown): string | null {
  if (value === undefined || value === null) return null; // Older clients still upload normally.
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value)) throw new ZelleProofError("Comprobante inválido.", 400);
  return value;
}

/** New uploads must belong to this uploader and this order. Saved legacy URLs can still be reviewed. */
export function receiptUrl(value: unknown, uid: string, orderId: string): string {
  if (typeof value !== "string") throw new ZelleProofError("Comprobante inválido.", 400);
  try {
    const url = new URL(value);
    const object = url.hostname === "firebasestorage.googleapis.com"
      ? decodeURIComponent(url.pathname.split("/o/")[1] ?? "")
      : url.hostname === "storage.googleapis.com"
        ? decodeURIComponent(url.pathname.split("/").slice(2).join("/")) : "";
    const prefix = `zelle-proofs/${uid}/${orderId}/`;
    if (url.protocol !== "https:" || !esImagenDeCasa(value) || !object.startsWith(prefix) || !/^comprobante\.[a-z0-9]{2,8}$/.test(object.slice(prefix.length))) throw new Error();
    return value;
  } catch { throw new ZelleProofError("Comprobante inválido.", 400); }
}

function check(order: Order, customerUid?: string) {
  if (customerUid && order.userId !== customerUid) throw new ZelleProofError("Sin permiso.", 403);
  if (order.paymentMethod !== "zelle") throw new ZelleProofError("Este pedido no es de Zelle.", 400);
  if (order.cancelledAt || order.paymentStatus === "refunded") throw new ZelleProofError("Este pedido está cerrado.", 409);
  if (customerUid && order.paymentStatus === "paid") throw new ZelleProofError("Este pedido ya está verificado. Si hay algo que corregir, escríbenos.", 409);
}

export async function attachReceipt(orderId: string, url: string | null, sha256: string | null, customerUid?: string) {
  const db = adminDb();
  const ref = db.doc(`orders/${orderId}`);
  const revision = randomUUID();
  const order = await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ZelleProofError("Pedido no encontrado.", 404);
    const order = { ...snap.data(), id: snap.id } as Order;
    check(order, customerUid);
    tx.update(ref, {
      zelleProofUrl: url, zelleProofSha256: url ? sha256 : null, zelleProofRevision: revision,
      zelleMarkedSentAt: url ? Date.now() : null, zelleProofAmountCents: null,
      zelleProofCheck: url ? "sin-revisar" : null, zelleProofTipReview: false,
      zelleProofWarnings: [],
      // A replacement invalidates only the tip derived from the old receipt.
      ...(order.tipSource === "zelle-receipt" ? { tipCents: null, tipSource: null } : {}),
    });
    return order;
  });
  return { order, read: url ? { orderId, url, revision, sha256 } satisfies ReceiptRead : null };
}

export async function prepareReceiptReview(orderId: string): Promise<ReceiptRead> {
  const db = adminDb();
  const ref = db.doc(`orders/${orderId}`);
  return db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ZelleProofError("Pedido no encontrado.", 404);
    const order = { ...snap.data(), id: snap.id } as Order;
    check(order);
    if (!order.zelleProofUrl) throw new ZelleProofError("Este pedido no tiene comprobante que revisar.", 400);
    if (!esImagenDeCasa(order.zelleProofUrl) || !order.zelleProofUrl.startsWith("https://")) throw new ZelleProofError("Comprobante inválido.", 400);
    const revision = randomUUID();
    tx.update(ref, { zelleProofRevision: revision });
    return { orderId, revision, url: order.zelleProofUrl, sha256: order.zelleProofSha256 ?? null };
  });
}

/** OCR may fail; the saved receipt and any manual payment decision must survive. */
export async function processReceipt(read: ReceiptRead, actor: AuditActor) {
  try {
    const text = await textoDeImagen(read.url, read.sha256);
    if (!text) return { estado: "sin-revisar", error: "No se pudo leer esta imagen. Puedes reintentar; si continúa, comprueba que Cloud Vision esté activado." };
    const db = adminDb();
    const ref = db.doc(`orders/${read.orderId}`);
    const result = await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const order = { ...snap.data(), id: snap.id } as Order;
      if (order.zelleProofRevision !== read.revision || order.zelleProofUrl !== read.url || order.cancelledAt || order.paymentStatus === "refunded" || order.paymentMethod !== "zelle") return null;
      // Vision has checked the uploaded bytes against this hash. Only retain a
      // warning; never expose another customer's order details on this document.
      const sameImage = read.sha256
        ? await tx.get(db.collection("orders").where("zelleProofSha256", "==", read.sha256).limit(2)) : null;
      const duplicate = sameImage?.docs.some(d => d.id !== read.orderId && !!d.data().zelleProofUrl) ?? false;
      const warnings = receiptWarnings(text, duplicate);
      const verdict = revisarComprobante(text, order.totalCents);
      const surplus = verdict.estado === "de-mas" ? verdict.sobranCents : 0;
      const manual = order.tipSource === "manual" || (order.tipSource !== "zelle-receipt" && (order.tipCents ?? 0) > 0);
      const eligible = !!read.sha256 && !duplicate && admitePropinaAutomatica(text) && surplus <= topeDePropina(order);
      const patch: Record<string, unknown> = {
        zelleProofCheck: verdict.estado, zelleProofAmountCents: montoGuardable(verdict),
        zelleProofWarnings: warnings,
        zelleProofTipReview: surplus > 0 && !eligible && !manual,
      };
      let tipChanged = false;
      if (!manual && (eligible || order.tipSource === "zelle-receipt")) {
        const tip = eligible ? surplus : 0;
        patch.tipCents = tip || null;
        patch.tipSource = "zelle-receipt";
        tipChanged = tip !== (order.tipCents ?? 0);
      }
      tx.update(ref, patch);
      return { order, verdict, tipChanged, tipCents: Number(patch.tipCents) || 0 };
    });
    if (!result) return { estado: "sin-revisar", superseded: true };
    if (result.tipChanged) await auditLog({
      action: "order.zelle-proof.tip", actor,
      summary: `Actualizó automáticamente la propina del pedido ${result.order.orderNum}: $${(result.tipCents / 100).toFixed(2)} según el comprobante`,
      meta: { orderId: read.orderId, revision: read.revision, beforeTipCents: result.order.tipCents ?? 0, tipCents: result.tipCents }, flagged: true,
    });
    return { estado: result.verdict.estado };
  } catch (error) {
    console.warn("[zelle-proof] lectura pendiente:", (error as Error).message);
    return { estado: "sin-revisar", error: "El comprobante está guardado, pero no se pudo completar su lectura. Puedes reintentar." };
  }
}
