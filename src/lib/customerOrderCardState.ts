import { awaitingCoordination } from "./orderState";
import { zelleOrderConfirmed } from "./zelleConfirmation";
import type { Order } from "./types";
import type { Locale } from "./i18n";

export type CustomerOrderGroup = "action" | "progress" | "history";
export type CustomerOrderAction = "zelle" | "pay" | "contact" | "none";

export type CustomerOrderCardState = {
  group: CustomerOrderGroup;
  action: CustomerOrderAction;
  title: string;
  description: string;
};

/** Customer-facing presentation, not a replacement for financial or production status.
 * A created order is not necessarily paid, and a receipt is not bank verification. */
export function customerOrderCardState(order: Order, locale: Locale = "es"): CustomerOrderCardState {
  const en = locale === "en";
  const state = (group: CustomerOrderGroup, action: CustomerOrderAction, es: string, english: string,
    descEs: string, descEn: string): CustomerOrderCardState => ({
      group, action, title: en ? english : es, description: en ? descEn : descEs,
    });

  if (order.cancelledAt) return state("history", "none", "Pedido cancelado", "Order cancelled",
    "Este pedido está cerrado. No envíes ningún pago.", "This order is closed. Do not send a payment.");
  if (order.paymentStatus === "refunded") return state("history", "none", "Pedido reembolsado", "Order refunded",
    "No necesitas enviar ningún pago.", "No payment is needed.");
  if (order.status >= 4) return state("history", "none",
    order.fulfillment === "pickup" ? "Pedido retirado" : "Pedido entregado",
    order.fulfillment === "pickup" ? "Picked up" : "Delivered",
    order.paymentStatus === "paid" ? "¡Gracias por elegir NOT!" : "Si tienes alguna duda sobre el saldo, escríbenos antes de pagar.",
    order.paymentStatus === "paid" ? "Thanks for choosing NOT!" : "If you have a question about the balance, contact us before paying.");

  // A failed payment requires assistance; repeating a transfer may duplicate a charge.
  if (order.paymentStatus === "failed") return state("action", "contact",
    "Problema con el pago", "Payment needs attention",
    "Escríbenos antes de intentar pagar otra vez.", "Contact us before trying to pay again.");

  if (awaitingCoordination(order)) return state("progress", "none",
    "Fecha de entrega por confirmar", "Delivery date being arranged",
    "Estamos coordinando tu entrega. Todavía no envíes el pago.",
    "We're arranging your delivery. Please do not pay yet.");

  if (order.paymentStatus === "paid") {
    if (order.status === 3) return state("progress", "none", "Pedido en camino", "Your order is on the way",
      "Tu pedido salió a reparto.", "Your order is out for delivery.");
    if (order.status === 2) return state("progress", "none",
      order.fulfillment === "pickup" ? "Listo para retirar" : "Pedido listo",
      order.fulfillment === "pickup" ? "Ready for pickup" : "Order ready",
      order.fulfillment === "pickup" ? "Ya puedes retirarlo según lo acordado." : "Pronto saldrá a reparto.",
      order.fulfillment === "pickup" ? "Ready for pickup as arranged." : "It will head out for delivery soon.");
    if (order.status === 1) return state("progress", "none", "En preparación", "We're preparing your order",
      "Tus medialunas están en el obrador.", "Your medialunas are being prepared.");
    return state("progress", "none", "Pago confirmado", "Payment confirmed",
      order.confirmedDate ? "Tu pedido está registrado para la fecha acordada." : "Estamos coordinando la fecha de tu pedido.",
      order.confirmedDate ? "Your order is scheduled for the agreed date." : "We're arranging your order date.");
  }

  if (zelleOrderConfirmed(order)) return state("progress", "none",
    "Comprobante aceptado", "Zelle receipt accepted",
    "Ya recibimos tu comprobante. Verificaremos el ingreso bancario; no vuelvas a pagar.",
    "Your receipt was accepted. Bank verification is separate; don't pay again.");

  if (order.paymentMethod === "zelle" && order.zelleProofUrl) return state("progress", "none",
    "Comprobante en revisión", "Zelle receipt under review",
    "Recibimos tu comprobante. Estamos verificándolo; no hagas otra transferencia.",
    "We received your receipt and are reviewing it. Don't send another transfer.");

  if (order.paymentMethod === "zelle") return state("action", "zelle",
    "Falta completar el pago Zelle", "Complete your Zelle payment",
    "Envía tu pago al destinatario de abajo y sube el comprobante.",
    "Send your payment to the recipient below, then upload the receipt.");

  return state("action", "pay", "Pago pendiente", "Payment pending",
    "Completa el pago de este mismo pedido. No necesitas crear otro.",
    "Complete payment on this order. You don't need to place another order.");
}

export function groupCustomerOrders(orders: readonly Order[]) {
  return {
    action: orders.filter(o => customerOrderCardState(o).group === "action"),
    progress: orders.filter(o => customerOrderCardState(o).group === "progress"),
    history: orders.filter(o => customerOrderCardState(o).group === "history"),
  };
}
