import type { CustomerOrderSummary } from "./customerOrderSummary";

/** Guidance only: never authorizes payment, changes an order or infers delivery. */
export function customerOrderNextStep(order: CustomerOrderSummary, locale: "es" | "en") {
  const en = locale === "en";
  const result = (es: string, english: string, action: "details" | "payment" | null = null) => ({
    message: en ? english : es, action,
  });
  if (order.cancelled || order.paymentStatus === "refunded") return result(
    "Este pedido está cerrado. Si necesitas ayuda, contacta con nosotros.",
    "This order is closed. Contact us if you need help.");
  if (order.needsDetails) return result("Completa tus datos para que podamos coordinar tu pedido.", "Complete your details so we can arrange your order.", "details");
  if (order.balanceDueCents > 0) return result("Hay una diferencia pendiente. Revisa el apartado de pago antes de hacer otra transferencia.", "There is an outstanding balance. Check the payment section before making another transfer.", "payment");
  if (order.proofReceived && order.paymentStatus === "pending") return result("Recibimos tu comprobante y estamos verificando el pago. No vuelvas a pagar.", "We received your receipt and are checking the payment. Do not pay again.");
  if (order.paymentStatus === "failed") return result("No pudimos confirmar el pago. Contacta con nosotros antes de volver a pagar.", "We could not confirm the payment. Contact us before paying again.", "payment");
  if (!order.confirmedDate && order.status === 0 && order.fulfillment === "pickup"
    && order.paymentMethod === "zelle" && order.paymentStatus === "pending" && order.canUploadProof) {
    return result("Tu pedido está registrado, pero el pago Zelle está pendiente. Consulta abajo el titular, correo y referencia; después sube el comprobante.",
      "Your order is saved, but Zelle payment is pending. See the recipient, email and reference below, then upload your receipt.", "payment");
  }
  if (!order.confirmedDate && order.status === 0) return result(
    order.paymentStatus === "paid" ? "Tu pago está confirmado. Todavía estamos coordinando la fecha de entrega o retiro." : "Estamos revisando la fecha de entrega o retiro. Espera nuestra confirmación antes de pagar.",
    order.paymentStatus === "paid" ? "Your payment is confirmed. We are still arranging the delivery or pickup date." : "We are reviewing your delivery or pickup date. Wait for our confirmation before paying.");
  if (order.paymentStatus === "pending" && order.paymentMethod === "zelle" && order.canUploadProof) {
    return result("Tu pedido todavía no está pagado. Consulta el titular, correo y referencia de Zelle a continuación; después envía tu comprobante. Si ya pagaste, no repitas la transferencia.",
      "Your order is not yet paid. See the Zelle recipient, email and reference below, then upload your receipt. If you already paid, don't transfer again.", "payment");
  }
  if (order.paymentStatus === "pending") return result("El pago figura pendiente. Revisa sus detalles; si ya pagaste, no lo repitas.", "Payment is listed as pending. Check the details; if you already paid, do not pay again.", "payment");
  if (order.fulfillment === "pickup" && order.status === 2) return result("Tu pedido está listo para retirar. Revisa los detalles de retiro abajo.", "Your order is ready for pickup. Check the pickup details below.");
  if (order.status === 4) return result("Tu pedido figura como entregado. Si algo no está bien, contacta con nosotros.", "Your order is marked as delivered. If something is not right, contact us.");
  return result("Por ahora no tienes que hacer nada más. Puedes volver a este enlace para consultar tu pedido.", "You do not need to do anything else right now. Return to this link to check your order.");
}
