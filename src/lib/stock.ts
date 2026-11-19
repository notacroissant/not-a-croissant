import "server-only";
import { adminDb } from "./firebase/admin";
import { prepareReferralRelease } from "./referralServer";
import { preparePromotionRelease } from "./promotionUsage";
import type { Order } from "./types";
import { queueOrderEmail } from "./orderEmailEvents";
import { prepareManualLinkClosure } from "./manualLinkLifecycle";

type CancellationResult =
  | { state: "missing" }
  | { state: "already-cancelled" | "changed" | "cancelled"; order: Order };

/** Must run after the order has been read and before any transaction writes. */
export async function restoreOrderStockInTransaction(tx: FirebaseFirestore.Transaction, order: Order) {
  const quantities = new Map<string, number>();
  for (const item of order.items ?? []) {
    const qty = Number(item.qty) || 0;
    if (item.productId && Number.isFinite(qty) && qty > 0) quantities.set(item.productId, (quantities.get(item.productId) ?? 0) + qty);
  }
  const products = await Promise.all([...quantities.keys()].map(id => tx.get(adminDb().doc(`products/${id}`))));
  for (const product of products) {
    const stock = product.data()?.stock;
    if (product.exists && typeof stock === "number" && Number.isFinite(stock)) tx.update(product.ref, { stock: Math.round((stock + quantities.get(product.id)!) * 12) / 12 });
  }
}

/** Re-read eligibility and release inventory in the same commit. A stale scan,
 * failed write, or concurrent/repeated cancellation cannot return stock twice. */
export async function cancelOrderAndRestoreStock(
  orderId: string,
  options: { canCancel: (order: Order) => boolean; refunded?: boolean; now?: number; internalNote?: string; notifyExpiry?: boolean; cancellationReason?: string },
): Promise<CancellationResult> {
  const db = adminDb();
  const ref = db.doc(`orders/${orderId}`);
  return db.runTransaction(async tx => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists) return { state: "missing" };
    const order = { ...snapshot.data(), id: snapshot.id } as Order;
    if (order.cancelledAt) return { state: "already-cancelled", order };
    if (order.refundOperation && order.refundOperation.status !== "completed") return { state: "changed", order };
    if (!options.canCancel(order)) return { state: "changed", order };
    const applyReferralRelease = order.paymentStatus !== "paid" && order.paymentStatus !== "refunded"
      ? await prepareReferralRelease(tx, order)
      : () => {};
    const unpaid = order.paymentStatus !== "paid" && order.paymentStatus !== "refunded";
    const applyPromotionRelease = unpaid ? await preparePromotionRelease(tx, order) : () => {};
    const quota = unpaid && order.promotionVersion && order.couponCode && !order.referralClaimKeys?.length
      ? await tx.get(db.doc(`coupons/${order.couponCode}`)) : null;
    const closeLinks = await prepareManualLinkClosure(tx, order, options.now ?? Date.now());
    await restoreOrderStockInTransaction(tx, order);
    closeLinks();
    applyReferralRelease();
    applyPromotionRelease();
    if (quota?.exists) tx.update(quota.ref, { usedCount: Math.max(0, Number(quota.data()?.usedCount) - 1 || 0) });
    const now = options.now ?? Date.now();
    const patch = {
      cancelledAt: now, stockReturnedAt: now,
      ...(options.cancellationReason ? { cancellationReason: options.cancellationReason } : {}),
      ...(options.refunded ? { paymentStatus: "refunded" as const } : {}),
      ...(options.internalNote ? { adminNote: null } : {}),
    };
    tx.update(ref, patch);
    if (options.notifyExpiry && unpaid) queueOrderEmail(tx, order, "unpaid-expired");
    if (options.internalNote) tx.set(db.doc(`orderNotes/${orderId}`), { note: options.internalNote, updatedAt: now });
    return { state: "cancelled", order: { ...order, ...patch } };
  });
}

/** Payment attempts/invoices need reconciliation, not automatic expiry. */
export function canExpireUnpaidOrder(order: Partial<Order>, cutoff: number): boolean {
  return order.status === 0 &&
    (order.fulfillment === "pickup" || order.subscription === true) &&
    (order.paymentStatus === "pending" || order.paymentStatus === "failed") &&
    !order.cancelledAt && !order.zelleProofUrl && !order.zelleMarkedSentAt &&
    !order.stripeInvoiceId && !order.stripePaymentIntentId &&
    typeof order.createdAt === "number" && order.createdAt < cutoff;
}


