import { sendOrderNotification } from "@/lib/orderNotifications";
import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import { sendEmail, orderConfirmationEmail } from "@/lib/email";
import { normalizeLocale } from "@/lib/i18n";
import { orderHasFrozenClassics } from "@/lib/frozenBakeGuide";

/** Retry the original customer event only. Admin alerts/push are not replayed. */
export async function ensureOrderRecoveryEmail(orderId: string, userId: string) {
  try {
    const order = (await adminDb().doc(`orders/${orderId}`).get()).data();
    if (!order || order.userId !== userId) return;
    await sendOrderNotification(orderId, "order-created");
    if (order.customerConfirmationEmailAllowed !== true || !order.customerEmail) return;
    const mail = orderConfirmationEmail(order.orderNum, order.totalCents, order.paymentMethod === "zelle", normalizeLocale(order.locale) ?? "es", order.fulfillment, orderHasFrozenClassics(order.items));
    await sendEmail({ orderId, dedupeKey: "order-created-customer", to: order.customerEmail, ...mail });
  } catch (error) {
    // Checkout must still return its committed order. A later replay or the
    // existing email-delivery retry UI can retry the same durable email event.
    console.error("[orders] recovery email could not be prepared", error);
  }
}

