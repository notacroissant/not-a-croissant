import "server-only";
import { recordOrderFunnel } from "./funnelServer";
import { adminDb } from "./firebase/admin";
import { sendAdminPush } from "./push";
import { webPushConfigured } from "./adminWebPush";
import { sincronizarEntregaEnSegundoPlano } from "./gcal";

/** A confirmed payment alerts the team once, regardless of which reconciliation path won. */
export async function notifyAdminPayment(orderId: string) {
  sincronizarEntregaEnSegundoPlano({ id: orderId }, true);
  await recordOrderFunnel(orderId, "paid");
  if (!webPushConfigured() && !process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY) return;
  try {
    const db = adminDb(), event = db.doc(`adminNotificationEvents/payment-${orderId}`);
    const order = await db.runTransaction(async tx => {
      const [seen, snap] = await Promise.all([tx.get(event), tx.get(db.doc(`orders/${orderId}`))]);
      const row = snap.data();
      if (seen.exists || !row || row.paymentStatus !== "paid" || row.cancelledAt || row.stripeInvoiceSyncReview) return null;
      tx.create(event, { type: "payment", orderId, createdAt: Date.now() });
      return row;
    });
    if (order) await sendAdminPush(`Pago confirmado ${order.orderNum}`, `${order.customerName || "Cliente"} · $${(Number(order.totalCents) / 100).toFixed(2)}`, { url: `/app/admin?s=pedidos&q=${encodeURIComponent(order.orderNum)}`, type: "payment", tag: `payment-${orderId}` });
  } catch { console.error("[push] payment notification unavailable"); }
}
