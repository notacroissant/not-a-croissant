import type { Locale } from "./i18n";

export const CANCELLATION_REASON_MAX_LENGTH = 500;

/** Customer-facing suggestions. The administrator can edit the final wording. */
export function cancellationReasonSuggestions(locale: Locale = "es") {
  const en = locale === "en";
  return [
    { label: "Menos de 24 horas de anticipación", text: en
      ? "We need at least 24 hours' notice before the start of your selected day to prepare your order. We couldn't fulfill this order within that timeframe."
      : "Necesitamos recibir el pedido al menos 24 horas antes del inicio del día elegido para poder prepararlo. No pudimos atender este pedido con la anticipación necesaria." },
    { label: "Sin disponibilidad para esa fecha", text: en
      ? "Unfortunately, we don't have availability to fulfill your order on the requested date. Please contact us so we can help you choose another date."
      : "Lamentablemente, no tenemos disponibilidad para atender tu pedido en la fecha solicitada. Escríbenos para que podamos ayudarte a elegir otra fecha." },
    { label: "A petición del cliente", text: en
      ? "We've cancelled your order as you requested."
      : "Cancelamos tu pedido según nos solicitaste." },
    { label: "Pedido duplicado", text: en
      ? "This order was placed twice, so we've cancelled the duplicate."
      : "Este pedido se realizó dos veces, por lo que cancelamos el duplicado." },
  ];
}
