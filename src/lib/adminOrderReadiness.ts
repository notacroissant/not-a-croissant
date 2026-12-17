import type { Order } from "./types";
import { serviceDateLabel } from "./serviceSchedule";
import { zelleOrderConfirmed } from "./zelleConfirmation";

export type ReadinessState = "done" | "needs-action" | "waiting" | "blocked";
export interface ReadinessStep { id: "date" | "payment" | "production"; name: string; state: ReadinessState; title: string; detail: string }

/** Display-only states. Never infer a bank transfer from an uploaded Zelle receipt. */
export function adminOrderReadiness(o: Order): ReadinessStep[] {
  const closed = !!o.cancelledAt || o.paymentStatus === "refunded";
  const dateConfirmed = o.confirmedDate;
  const bankPaid = o.paymentStatus === "paid";
  const allowedForProduction = bankPaid || zelleOrderConfirmed(o);
  const hasAddress = o.fulfillment !== "delivery" || !!(o.address?.line1?.trim() && o.address?.city?.trim() && o.address?.zip?.trim());
  const addressPending = !!o.manualCustomerAddressPending || !hasAddress;
  const date: ReadinessStep = closed
    ? { id: "date", name: "1. Fecha", state: "blocked", title: "Cerrado", detail: "No confirmar fechas de un pedido cerrado" }
    : dateConfirmed
      ? { id: "date", name: "1. Fecha", state: "done", title: "Confirmada", detail: serviceDateLabel(dateConfirmed, "es", "compactWeekday") }
      : addressPending
        ? { id: "date", name: "1. Fecha", state: "blocked", title: "Falta dirección", detail: "Comprueba la dirección antes de confirmar" }
        : { id: "date", name: "1. Fecha", state: "needs-action", title: "Sin confirmar", detail: o.pickupDate ? `Solicitada: ${serviceDateLabel(o.pickupDate, "es", "compactWeekday")}` : "Acordar fecha con el cliente" };
  const payment: ReadinessStep = closed
    ? { id: "payment", name: "2. Pago", state: "blocked", title: "Pedido cerrado", detail: "No solicitar otro pago" }
    : bankPaid
      ? { id: "payment", name: "2. Pago", state: "done", title: "Confirmado", detail: "Pago verificado" }
      : o.stripeInvoiceSyncReview
        ? { id: "payment", name: "2. Pago", state: "needs-action", title: "Revisar Stripe", detail: "No volver a cobrar sin conciliar" }
      : o.paymentStatus === "failed"
        ? { id: "payment", name: "2. Pago", state: "needs-action", title: "Pago fallido", detail: "Comprobar el intento antes de cobrar" }
      : o.paymentMethod === "zelle" && o.zelleProofUrl
        ? { id: "payment", name: "2. Pago", state: "needs-action", title: "Revisar Zelle", detail: "Comprobante recibido; banco sin verificar" }
      : !dateConfirmed && o.fulfillment === "delivery"
        ? { id: "payment", name: "2. Pago", state: "waiting", title: "No solicitar aún", detail: "Primero confirma la fecha de delivery" }
      : o.paymentMethod === "zelle"
        ? { id: "payment", name: "2. Pago", state: "waiting", title: "Esperando cliente", detail: "Falta el comprobante Zelle" }
      : { id: "payment", name: "2. Pago", state: "waiting", title: "Pendiente", detail: "Aún no consta un pago confirmado" };
  const production: ReadinessStep = closed
    ? { id: "production", name: "3. Obrador", state: "blocked", title: "Cerrado", detail: "No preparar" }
    : o.status >= 4
      ? { id: "production", name: "3. Obrador", state: "done", title: o.fulfillment === "pickup" ? "Retirado" : "Entregado", detail: "Pedido completado" }
      : o.status === 3
        ? { id: "production", name: "3. Obrador", state: "done", title: "En reparto", detail: "Pendiente de entregar" }
      : o.status === 2
        ? { id: "production", name: "3. Obrador", state: "done", title: "Listo", detail: "Pendiente de entrega / retiro" }
      : o.status === 1
        ? { id: "production", name: "3. Obrador", state: "done", title: "En preparación", detail: "Ya está en producción" }
      : !dateConfirmed || !allowedForProduction || addressPending
        ? { id: "production", name: "3. Obrador", state: "blocked", title: "No preparar", detail: "Espera fecha, pago y datos válidos" }
      : { id: "production", name: "3. Obrador", state: "needs-action", title: "Por preparar", detail: bankPaid ? "Fecha y pago confirmados" : "Comprobante aceptado; banco por verificar" };
  return [date, payment, production];
}
