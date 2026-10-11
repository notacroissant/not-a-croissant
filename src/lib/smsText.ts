import type { Order } from "./types";

export type OrderSmsEvent = "order-created" | "payment-confirmed" | "date-confirmed" | "receipt-received" | "payment-reminder" | "status-2" | "status-3" | "status-4";
/** Only service messages; no product, discount, newsletter or referral content. */
export function orderSmsText(order: Order, event: OrderSmsEvent, link: string): string | null {
  const en = order.smsConsent?.locale === "en";
  let text: string;
  switch (event) {
    case "order-created":
      if (!Number.isFinite(order.createdAt) || Date.now() - order.createdAt > 86_400_000) return null;
      text = en ? "We received your order. View its details and payment instructions:" : "Recibimos tu pedido. Consulta los detalles e instrucciones de pago:"; break;
    case "payment-confirmed":
      if (order.paymentStatus !== "paid") return null;
      text = en ? "Your payment is confirmed. View your order:" : "Tu pago está confirmado. Consulta tu pedido:"; break;
    case "date-confirmed":
      if (!order.confirmedDate) return null;
      text = en ? `Your ${order.fulfillment === "delivery" ? "delivery" : "pickup"} date is confirmed: ${order.confirmedDate}. Details and payment instructions:` : `Confirmamos tu fecha de ${order.fulfillment === "delivery" ? "entrega" : "recogida"}: ${order.confirmedDate}. Detalles e instrucciones de pago:`; break;
    case "receipt-received":
      if (!order.zelleProofUrl || order.paymentStatus === "paid") return null;
      text = en ? "We received your Zelle receipt. It is being reviewed. Order details:" : "Recibimos tu comprobante de Zelle. Está en revisión. Consulta el pedido:"; break;
    case "payment-reminder":
      if (order.paymentStatus === "paid" || order.zelleProofUrl) return null;
      text = en ? "Your order still needs payment. View payment instructions and upload your receipt if paying by Zelle:" : "Tu pedido tiene un pago pendiente. Consulta las instrucciones y sube el comprobante si pagas por Zelle:"; break;
    default: {
      const status = Number(event.slice(-1));
      if (order.status !== status || status < 2 || status > 4) return null;
      text = status === 2 ? (en ? "Your order is ready. View pickup or delivery details:" : "Tu pedido está listo. Consulta los detalles de recogida o entrega:")
        : status === 3 ? (en ? "Your order is on its way. View delivery details:" : "Tu pedido está en camino. Consulta los detalles de entrega:")
        : (en ? "Your order has been delivered. View your order:" : "Tu pedido está entregado. Consulta el pedido:");
    }
  }
  return `Not a Croissant · ${order.orderNum}: ${text} ${link} ${en ? "Reply STOP to unsubscribe, HELP for help." : "Responde STOP para darte de baja, HELP para ayuda."}`;
}
