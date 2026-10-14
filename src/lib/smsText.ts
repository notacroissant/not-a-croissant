import type { Order } from "./types";
import { effectiveTimeSlot, timeSlotLabel, validServiceDate } from "./serviceSchedule";

export type OrderSmsEvent = "order-created" | "payment-confirmed" | "date-confirmed" | "receipt-received" | "payment-reminder" | "status-2" | "status-3" | "status-4";
/** Only service messages; no product, discount, newsletter or referral content. */
export function orderSmsText(order: Order, event: OrderSmsEvent, link: string): string | null {
  const en = order.smsConsent?.locale === "en";
  const locale = en ? "en" : "es";
  let text: string;
  let action = en ? "View your order:" : "Consulta tu pedido:";
  switch (event) {
    case "order-created":
      if (!Number.isFinite(order.createdAt) || Date.now() - order.createdAt > 86_400_000) return null;
      text = en ? "Order received! One step closer to your medialunas." : "¡Pedido recibido! Un paso más cerca de tus medialunas.";
      action = en ? "Details and next steps:" : "Detalles y próximos pasos:"; break;
    case "payment-confirmed":
      if (order.paymentStatus !== "paid") return null;
      text = en ? "Payment confirmed. Your medialunas are one step closer!" : "Pago confirmado. ¡Tus medialunas están un paso más cerca!"; break;
    case "date-confirmed": {
      if (!validServiceDate(order.confirmedDate)) return null;
      // This is a calendar date, not an instant: never shift it to the previous day.
      const date = new Intl.DateTimeFormat(en ? "en-US" : "es-US", {
        weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
      }).format(new Date(`${order.confirmedDate}T12:00:00Z`));
      text = en ? `It's a date! Your ${order.fulfillment === "delivery" ? "delivery" : "pickup"} is set for ${date}.`
        : `¡Tenemos fecha! Tu ${order.fulfillment === "delivery" ? "entrega" : "recogida"} será el ${date}.`;
      const slot = effectiveTimeSlot(order);
      if (slot) text += `\n${en ? "Time" : "Franja"}: ${timeSlotLabel(slot, locale)}.`;
      if (order.paymentStatus !== "paid" && !order.zelleProofUrl) action = en ? "Details and payment:" : "Detalles y pago:";
      break;
    }
    case "receipt-received":
      if (!order.zelleProofUrl || order.paymentStatus === "paid") return null;
      text = en ? "Receipt received! We're reviewing your Zelle payment." : "¡Comprobante recibido! Estamos revisando tu pago por Zelle."; break;
    case "payment-reminder":
      if (order.paymentStatus === "paid" || order.zelleProofUrl) return null;
      text = en ? "A little reminder: your payment is still pending. Paid by Zelle? Upload your receipt below."
        : "Un pequeño recordatorio: tu pago sigue pendiente. ¿Pagaste por Zelle? Sube tu comprobante aquí.";
      action = en ? "Payment and receipt:" : "Pago y comprobante:"; break;
    default: {
      const status = Number(event.slice(-1));
      if (order.status !== status || status < 2 || status > 4) return null;
      text = status === 2 ? (en ? "Your medialunas are ready!" : "¡Tus medialunas están listas!")
        : status === 3 ? (en ? "Your medialunas are on their way. Almost there!" : "Tus medialunas ya van en camino. ¡Ya falta menos!")
        : order.fulfillment === "pickup" ? (en ? "Picked up. Enjoy every bite!" : "¡Pedido recogido! A disfrutar de cada bocado.")
        : (en ? "Delivered. Enjoy every bite!" : "¡Pedido entregado! A disfrutar de cada bocado.");
      if (status === 2) action = en ? `${order.fulfillment === "delivery" ? "Delivery" : "Pickup"} details:`
        : `Detalles de ${order.fulfillment === "delivery" ? "entrega" : "recogida"}:`;
    }
  }
  return `Not a Croissant - ${order.orderNum}\n\n${text}\n\n${action}\n${link}\n\n${en ? "Reply STOP to unsubscribe, HELP for help." : "Responde STOP para darte de baja, HELP para ayuda."}`;
}
