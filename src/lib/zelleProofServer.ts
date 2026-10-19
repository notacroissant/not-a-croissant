import { sendOrderNotification } from "@/lib/orderNotifications";
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { auditLog, type AuditActor } from "./audit";
import { admitePropinaAutomatica, montoGuardable, revisarComprobante } from "./comprobante";
import { esImagenDeCasa } from "./imageHost";
import { topeDePropina } from "./orderPayment";
import { textoDeImagen } from "./vision";
import { receiptWarnings } from "./zelleReview";
import { receiptDateIsCurrent, receiptMatchesOrder, receiptMatchesRecipient, receiptReference, zelleConfirmationSignature, zelleOrderConfirmed } from "./zelleConfirmation";
import { publicStoreConfig } from "./storeConfig";
import { scheduleOrder, ServiceScheduleError } from "./serviceScheduleServer";
import { kitchenDate } from "./kitchen";
import { sendEmail, zelleOrderConfirmedEmail } from "./email";
import { sendAdminPush } from "./push";
import { isZelleReceiptObjectPath } from "./zelleReceiptPath";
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
    if (url.protocol !== "https:" || !esImagenDeCasa(value) || !isZelleReceiptObjectPath(object, uid, orderId)) throw new Error();
    return value;
  } catch { throw new ZelleProofError("Comprobante inválido.", 400); }
}

function check(order: Order, customerUid?: string) {
  if (customerUid && order.userId !== customerUid) throw new ZelleProofError("Sin permiso.", 403);
  if (order.paymentMethod !== "zelle") throw new ZelleProofError("Este pedido no es de Zelle.", 400);
  if (order.cancelledAt || order.paymentStatus === "refunded") throw new ZelleProofError("Este pedido está cerrado.", 409);
  if (customerUid && order.checkoutMode === "zelle-link" && order.fulfillment === "delivery" && !order.confirmedDate) throw new ZelleProofError("Primero debemos confirmar la entrega. Todavía no envíes el pago.", 409);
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
      zelleProofWarnings: [], zelleOrderConfirmedAt: null, zelleOrderConfirmedSignature: null,
      zelleProofReviewVersion: 0,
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

/** A receipt can confirm a link order for preparation, but never mark its bank payment paid. */
export async function processReceipt(read: ReceiptRead, actor: AuditActor) {
  try {
    const text = await textoDeImagen(read.url, read.sha256);
    if (!text) return { estado: "sin-revisar", confirmed: false, error: "No se pudo leer esta imagen. Puedes reintentar; si continúa, comprueba que Cloud Vision esté activado." };
    const db = adminDb();
    const ref = db.doc(`orders/${read.orderId}`);
    const result = await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const order = { ...snap.data(), id: snap.id } as Order;
      if (order.zelleProofRevision !== read.revision || order.zelleProofUrl !== read.url || order.cancelledAt || order.paymentStatus === "refunded" || order.paymentMethod !== "zelle") return null;
      const sameImage = read.sha256
        ? await tx.get(db.collection("orders").where("zelleProofSha256", "==", read.sha256).limit(2)) : null;
      let duplicate = sameImage?.docs.some(d => d.id !== read.orderId && !!d.data().zelleProofUrl) ?? false;
      const linkOrder = order.checkoutMode === "zelle-link";
      const transferRef = receiptReference(text);
      const claimRefs = [
        ...(read.sha256 ? [db.doc(`zelleReceiptClaims/image-${read.sha256}`)] : []),
        ...(transferRef ? [db.doc(`zelleReceiptClaims/transaction-${createHash("sha256").update(transferRef).digest("hex")}`)] : []),
      ];
      // The claim documents serialize concurrent uploads, including different images of one transfer.
      for (const claimRef of claimRefs) {
        const claim = await tx.get(claimRef);
        if (claim.exists && claim.data()?.orderId !== order.id) duplicate = true;
      }
      const warnings = receiptWarnings(text, duplicate);
      const now = Date.now();
      {
        const config = publicStoreConfig((await tx.get(db.doc("config/store"))).data() ?? {});
        if (!receiptMatchesRecipient(text, config.zelleRecipient, config.zelleName)) warnings.push("recipient");
        if (!transferRef) warnings.push("reference");
        if (!receiptMatchesOrder(text, order.orderNum)) warnings.push("order-code");
        if (!receiptDateIsCurrent(text, order.createdAt, now)) warnings.push("date");
        if (!read.sha256 && !warnings.includes("unclear")) warnings.push("unclear");
      }
      // A package receipt covers all four allocations, never an oversized tip on one order.
      const verdict = revisarComprobante(text, order.prepaidPlan?.paidTotalCents ?? order.totalCents);
      const surplus = verdict.estado === "de-mas" ? verdict.sobranCents : 0;
      const manual = order.tipSource === "manual" || (order.tipSource !== "zelle-receipt" && (order.tipCents ?? 0) > 0);
      const eligible = !order.prepaidPlan && !!read.sha256 && warnings.length === 0 && admitePropinaAutomatica(text) && surplus <= topeDePropina(order);
      const patch: Record<string, unknown> = {
        zelleProofCheck: verdict.estado, zelleProofAmountCents: montoGuardable(verdict),
        zelleProofWarnings: warnings,
        zelleProofReviewVersion: 2,
        zelleProofTipReview: surplus > 0 && (!!order.prepaidPlan || !eligible && !manual),
      };
      let tipChanged = false;
      if (!manual && (eligible || order.tipSource === "zelle-receipt")) {
        const tip = eligible ? surplus : 0;
        patch.tipCents = tip || null;
        patch.tipSource = "zelle-receipt";
        tipChanged = tip !== (order.tipCents ?? 0);
      }
      let current = { ...order, ...patch } as Order;
      let notifyConfirmation = false;
      if (linkOrder && order.paymentStatus === "pending" && order.status === 0) {
        patch.zelleOrderConfirmedAt = null;
        patch.zelleOrderConfirmedSignature = null;
        const goodAmount = verdict.estado === "coincide" || verdict.estado === "de-mas";
        let canConfirm = eligible && goodAmount && warnings.length === 0 && !order.paymentEditedAt && !order.statusEditedAt && !(order.balanceDueCents && order.balanceDueCents > 0);
        // Delivery approval is always a staff decision. Pickups use the same capacity transaction as staff scheduling.
        if (canConfirm && order.fulfillment === "pickup" && !order.confirmedDate) {
          if (!order.pickupDate || order.pickupDate < kitchenDate()) {
            canConfirm = false; warnings.push("availability");
          } else {
            try { current = (await scheduleOrder(tx, db, current, order.pickupDate, order.timeSlot, now)).order; }
            catch (error) {
              if (!(error instanceof ServiceScheduleError)) throw error;
              canConfirm = false; warnings.push("availability");
            }
          }
        }
        canConfirm = canConfirm && !!current.confirmedDate;
        if (canConfirm) {
          patch.zelleOrderConfirmedAt = order.zelleOrderConfirmedAt || now;
          patch.zelleOrderConfirmedSignature = zelleConfirmationSignature(current);
          notifyConfirmation = order.zelleOrderNotifiedSignature !== patch.zelleOrderConfirmedSignature;
          if (notifyConfirmation) patch.zelleOrderNotifiedSignature = patch.zelleOrderConfirmedSignature;
        }
      }
      // Apply duplicate-transfer protection to ordinary and link orders alike.
      // All transaction reads (including scheduling) must precede these writes.
      if (eligible && (verdict.estado === "coincide" || verdict.estado === "de-mas")) {
        for (const claimRef of claimRefs) tx.set(claimRef, { orderId: order.id, acceptedAt: now });
      }
      tx.update(ref, patch);
      current = { ...current, ...patch } as Order;
      return { order, current, verdict, tipChanged, tipCents: Number(patch.tipCents) || 0, notifyConfirmation };
    });
    if (!result) return { estado: "sin-revisar", confirmed: false, superseded: true };
    if (result.tipChanged) await auditLog({
      action: "order.zelle-proof.tip", actor,
      summary: `Actualizó automáticamente la propina del pedido ${result.order.orderNum}: $${(result.tipCents / 100).toFixed(2)} según el comprobante`,
      meta: { orderId: read.orderId, revision: read.revision, beforeTipCents: result.order.tipCents ?? 0, tipCents: result.tipCents }, flagged: true,
    });
    if (result.notifyConfirmation) {
      await auditLog({ action: "order.zelle-confirmed", actor,
        summary: `Confirmó automáticamente el pedido ${result.order.orderNum} para preparar; ingreso bancario pendiente de verificar`,
        meta: { orderId: read.orderId, revision: read.revision, bankConfirmed: false }, flagged: false });
      const o = result.current;
      await sendOrderNotification(o.id, "date-confirmed");
      if (o.customerEmail) await sendEmail({ orderId: o.id, to: o.customerEmail, ...zelleOrderConfirmedEmail(o.orderNum, o.confirmedDate!, o.fulfillment, o.locale) });
      await sendAdminPush(`Pedido confirmado ${o.orderNum}`, `${o.customerName} · comprobante aceptado · banco por verificar`, { url: "/app/admin", type: "zelle" });
    }
    return { estado: result.verdict.estado, confirmed: zelleOrderConfirmed(result.current) };
  } catch (error) {
    console.warn("[zelle-proof] lectura pendiente:", (error as Error).message);
    return { estado: "sin-revisar", confirmed: false, error: "El comprobante está guardado, pero no se pudo completar su lectura. Puedes reintentar." };
  }
}
