import "server-only";
import { randomUUID } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { receiptId, ZelleProofError, type ReceiptRead } from "./zelleProofServer";
import type { Order } from "./types";
import { activeManualGrant } from "./manualLinkPolicy";
import { hasOrderLinkVerification, orderLinkScope } from "./orderLinkVerification";

/** The link, unpaid state and first receipt are checked in the SAME transaction.
 * A parallel upload, staff payment verification or link rotation wins safely.
 * Unlike the staff receipt editor, this capability never replaces a receipt. */
export async function attachManualOrderReceipt(orderId: string, linkHash: string, url: string, sha256: string, request: Request) {
  receiptId(orderId);
  if (!/^[a-f0-9]{64}$/.test(linkHash) || !/^[a-f0-9]{64}$/.test(sha256)) {
    throw new ZelleProofError("Comprobante inválido.", 400);
  }
  const db = adminDb(), ref = db.doc(`orders/${orderId}`);
  const revision = randomUUID();
  const order = await db.runTransaction(async tx => {
    const [orderSnap, linkSnap] = await Promise.all([
      tx.get(ref), tx.get(db.doc(`manualOrderLinks/${orderId}`)),
    ]);
    const link = linkSnap.data();
    if (!activeManualGrant(link, linkHash, (orderSnap.data() ?? {}) as Order)) {
      throw new ZelleProofError("Enlace no válido o caducado.", 403);
    }
    if (!orderSnap.exists) throw new ZelleProofError("Pedido no encontrado.", 404);
    const current = { ...orderSnap.data(), id: orderSnap.id } as Order;
    if (!hasOrderLinkVerification(request, orderLinkScope("manual", current, linkHash))) {
      throw new ZelleProofError("Verifica el correo del pedido antes de subir el comprobante.", 403);
    }
    if (current.source !== "manual" || current.userId !== "manual" || current.cancelledAt ||
      current.paymentMethod !== "zelle" || current.paymentStatus !== "pending" || current.zelleProofUrl ||
      current.fulfillment === "delivery" && !current.confirmedDate) {
      throw new ZelleProofError("El pedido ya tiene un comprobante, un pago registrado o está cerrado.", 409);
    }
    tx.update(ref, {
      zelleProofUrl: url, zelleProofSha256: sha256, zelleProofRevision: revision,
      zelleMarkedSentAt: Date.now(), zelleProofAmountCents: null, zelleProofCheck: "sin-revisar",
      zelleProofTipReview: false, zelleProofWarnings: [], zelleProofReviewVersion: 0,
      zelleOrderConfirmedAt: null, zelleOrderConfirmedSignature: null,
      ...(current.tipSource === "zelle-receipt" ? { tipCents: null, tipSource: null } : {}),
    });
    return current;
  });
  return { order, read: { orderId, url, revision, sha256 } satisfies ReceiptRead };
}
