import type { Order } from "./types";
import { invoiceCredit, orderDue } from "./paymentTerms";

export type OrderAttentionKind = "closed" | "refund" | "invoice" | "address" | "date" | "proof" | "payment" | "fulfillment" | "customer";
export type OrderAttentionTab = "pedido" | "pago" | "editar";
export interface OrderAttention {
  kind: OrderAttentionKind;
  title: string;
  detail: string;
  tab: OrderAttentionTab | null;
}

/** Customer must provide a Zelle receipt; a reservation is not a confirmed sale.
 * Delivery dates must be agreed before payment is even offered. */
export function zelleAwaitingCustomer(o: Order): boolean {
  return !o.cancelledAt && o.status === 0 && o.paymentStatus === "pending"
    && o.paymentMethod === "zelle" && !o.zelleProofUrl
    && (o.fulfillment === "pickup" || !!o.confirmedDate);
}

/** Display-only guidance. Server guards and the production workflow still own all transitions. */
export function adminOrderAttention(o: Order): OrderAttention {
  if (o.refundOperation && o.refundOperation.status !== "completed") return {
    kind: "refund", title: "Revisar devolución", tab: "pago",
    detail: "Hay una devolución pendiente de resolver. Revisa la operación antes de cambiar el pago.",
  };
  if (o.cancelledAt) return { kind: "closed", title: "Pedido cancelado", detail: "El historial del pedido se conserva para consulta.", tab: null };
  if (o.paymentStatus === "refunded") return { kind: "closed", title: "Pago reembolsado", detail: "Consulta el historial y el estado de la devolución.", tab: null };
  if (o.stripeInvoiceSyncReview) return { kind: "invoice", title: "Revisar pago de factura", detail: "Stripe requiere una revisión. No registres otro cobro sin comprobar el pago anterior.", tab: "pago" };
  // Completed orders can still be unpaid, but no longer need delivery coordination.
  if (o.status < 4) {
    if (o.manualCustomerAddressPending) return { kind: "address", title: "Revisar dirección", detail: "El cliente envió una dirección. Todavía no se ha aplicado al pedido.", tab: "pedido" };
    if (o.fulfillment === "delivery" && (!o.address?.line1?.trim() || !o.address?.city?.trim() || !o.address?.zip?.trim())) return { kind: "address", title: "Completar dirección", detail: "Faltan datos de entrega. Confírmalos con el cliente antes de organizar el reparto.", tab: "editar" };
    // Staff can confirm an unapproved date even on a newly received (status 0)
    // Zelle order. The customer may still owe payment afterwards.
    if (!o.confirmedDate) return { kind: "date", title: "Confirmar fecha y franja", detail: o.fulfillment === "delivery" ? "Acuerda la entrega con el cliente. La confirmación habilita el pago; no significa que esté pagado." : "Confirma la fecha y la franja de retiro acordadas con el cliente; esto no verifica el pago.", tab: "pedido" };
    if (zelleAwaitingCustomer(o)) return { kind: "customer", title: "Esperando comprobante Zelle", detail: "Pedido registrado, pero sin comprobante ni pago confirmado. El cliente debe subirlo; no preparar todavía.", tab: null };
  }
  if (o.paymentMethod === "zelle" && o.paymentStatus === "pending" && o.zelleProofUrl) return { kind: "proof", title: "Revisar comprobante", detail: "El comprobante no confirma el ingreso. Comprueba el banco antes de marcar el pago.", tab: "pago" };
  if ((o.balanceDueCents ?? 0) > 0) return { kind: "payment", title: "Revisar saldo pendiente", detail: "El pedido tiene una diferencia por cobrar. Comprueba el saldo en Pago.", tab: "pago" };
  if (o.paymentStatus === "failed") return { kind: "payment", title: "Revisar pago fallido", detail: "No hay un pago confirmado. Comprueba el intento antes de pedir que se pague otra vez.", tab: "pago" };
  if (o.paymentStatus === "pending") return { kind: "payment", title: o.status >= 4 ? "Entregado · falta cobrar" : "Pendiente de pago", detail: o.status >= 4 ? "La entrega está completada, pero el pago sigue pendiente." : "El pago aún no está confirmado. Revisa el método y el importe antes de registrarlo.", tab: "pago" };
  if (o.status >= 4) return { kind: "closed", title: "Pedido completado", detail: "La entrega y el pago están registrados. No hay una acción pendiente.", tab: null };
  if (o.status === 3) return { kind: "fulfillment", title: "Confirmar entrega", detail: "El pedido está en reparto. Márcalo entregado cuando el cliente lo reciba.", tab: "pedido" };
  if (o.status === 2) return { kind: "fulfillment", title: o.fulfillment === "delivery" ? "Coordinar reparto" : "Pendiente de retiro", detail: o.fulfillment === "delivery" ? "El pedido está listo. Registra la salida cuando comience el reparto." : "El pedido está listo. Confirma la entrega cuando el cliente lo retire.", tab: "pedido" };
  return { kind: "fulfillment", title: o.status === 1 ? "En preparación" : "Revisar preparación", detail: "Consulta el estado de producción y marca el pedido listo cuando esté preparado.", tab: "pedido" };
}

export function adminPaymentSummary(o: Order) {
  const balance = Math.max(0, o.balanceDueCents ?? 0);
  // Failed attempts stay in the review queue without counting as expected receipts.
  const dueCents = o.paymentStatus === "failed" && !o.cancelledAt ? Math.max(0, o.totalCents) : orderDue(o);
  const label = o.paymentStatus === "refunded" ? "Reembolsado"
    : o.cancelledAt ? "Pedido cancelado"
    : invoiceCredit(o) ? "Abono en factura"
    : balance > 0 && o.paymentStatus === "paid" ? "Saldo pendiente"
    : o.paymentStatus === "paid" ? "Pago confirmado"
    : o.paymentStatus === "failed" ? "Pago fallido"
    : o.paymentMethod === "zelle" && o.zelleProofUrl ? "Comprobante por revisar"
    : zelleAwaitingCustomer(o) ? "Zelle · sin comprobante" : "Pago pendiente";
  return { label, dueCents };
}
