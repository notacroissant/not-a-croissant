"use client";

import { useI18n } from "@/context/I18nContext";
import { zelleOrderConfirmed } from "@/lib/zelleConfirmation";
import type { Order } from "@/lib/types";

export default function ZelleOrderStatus({ order }: { order: Order }) {
  const { locale } = useI18n();
  const confirmed = zelleOrderConfirmed(order);
  const en = locale === "en";
  return <div role="status" style={{ marginTop: 12, padding: 14, border: "1px solid currentColor", borderRadius: 12, fontSize: 14, lineHeight: 1.5 }}>
    <strong>{confirmed ? (en ? "Order confirmed" : "Pedido confirmado") : (en ? "Receipt received · under review" : "Comprobante recibido · en revisión")}</strong>
    <div>{confirmed
      ? (en ? "Your receipt was accepted. You do not need to pay again." : "Aceptamos tu comprobante. No necesitas volver a pagar.")
      : (en ? "We will check your receipt and contact you if anything is missing. Please do not pay again." : "Revisaremos el comprobante y te contactaremos si falta algún dato. No vuelvas a pagar.")}</div>
  </div>;
}
