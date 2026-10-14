import "server-only";
import { sendOrderSms } from "./orderSms";
import { dispatchOrderWhatsapp } from "./orderWhatsapp";
import type { OrderSmsEvent } from "./smsText";

/** Channel selection is stored on the order. No cross-channel fallback after a failure. */
export async function sendOrderNotification(orderId: string, event: OrderSmsEvent) {
  const [sent] = await Promise.all([sendOrderSms(orderId, event), dispatchOrderWhatsapp(orderId)]);
  return sent;
}
