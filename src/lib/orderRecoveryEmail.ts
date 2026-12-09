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
    // On a fast successful payment or a cancelled order, never send a delayed
    // "payment pending" email. The payment/cancellation event owns that state.
    if (order.customerConfirmationEmailAllowed !== true || !order.customerEmail ||
        order.paymentStatus !== "pending" || order.cancelledAt) return;
    const items = (Array.isArray(order.items) ? order.items : []).map((item: { name?: string; productId?: string; unit?: string; qty?: number }) => ({
      name: typeof item.name === "string" ? item.name : "",
      productId: item.productId,
      unit: item.unit === "dozen" ? "dozen" as const : "unit" as const,
      qty: typeof item.qty === "number" ? item.qty : 0,
    }));
    const mail = orderConfirmationEmail(order.orderNum, order.totalCents, order.paymentMethod === "zelle", normalizeLocale(order.locale) ?? "es",
      order.fulfillment, orderHasFrozenClassics(order.items), {
        items,
        requestedDate: typeof order.pickupDate === "string" ? order.pickupDate : null,
        timeSlot: order.timeSlot === "morning" || order.timeSlot === "midday" ? order.timeSlot : null,
        deliveryWindowStart: order.deliveryWindowStart,
        deliveryWindowEnd: order.deliveryWindowEnd,
      });
    await sendEmail({ orderId, dedupeKey: "order-created-customer", to: order.customerEmail, ...mail });
  } catch (error) {
    // Checkout must still return its committed order. A later replay or the
    // existing email-delivery retry UI can retry the same durable email event.
    console.error("[orders] recovery email could not be prepared", error);
  }
}

