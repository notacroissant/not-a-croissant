import type { Order } from "./types";
import { admitePropinaAutomatica } from "./comprobante";

export type ZelleWarning = "duplicate" | "pending" | "failed" | "unclear" | "recipient" | "reference" | "order-code" | "date" | "availability";
export const ZELLE_WARNING: Record<ZelleWarning, string> = {
  recipient: "No se identifica el destinatario de Zelle configurado para NOT.",
  reference: "No se pudo leer el número de confirmación de la transferencia.",
  "order-code": "No aparece el código de este pedido en el comprobante, o corresponde a otro pedido.",
  date: "Falta una fecha legible o no corresponde a este pedido.",
  availability: "Revisa la disponibilidad de la fecha antes de confirmar el pedido.",
  duplicate: "La misma imagen está adjunta a otro pedido. Revisa que no se esté contando la misma transferencia dos veces.",
  pending: "La captura indica una transferencia pendiente, programada o una solicitud de dinero.",
  failed: "La captura menciona una transferencia fallida, cancelada o rechazada.",
  unclear: "La lectura no identifica con claridad una transferencia completada.",
};

/** Signals for human review, never a verdict about the image's authenticity. */
export function receiptWarnings(text: string, duplicate = false): ZelleWarning[] {
  const warnings: ZelleWarning[] = duplicate ? ["duplicate"] : [];
  if (/\b(failed|cancelled|canceled|declined|fallid[oa]|cancelad[oa]|rechazad[oa])\b/i.test(text)) warnings.push("failed");
  else if (/\b(pending|scheduled|request|requested|pendiente|programad[oa]|solicitud|solicitad[oa])\b/i.test(text)) warnings.push("pending");
  else if (!admitePropinaAutomatica(text)) warnings.push("unclear");
  return warnings;
}

export function zelleNeedsReview(order: Order): boolean {
  return !!order.zelleProofUrl && (
    order.zelleProofReviewVersion !== 2 ||
    !!order.zelleProofWarnings?.length || order.zelleProofTipReview === true ||
    order.zelleProofCheck === "ilegible" || order.zelleProofCheck === "sin-revisar" ||
    typeof order.zelleProofAmountCents !== "number" || order.zelleProofAmountCents < (order.prepaidPlan?.paidTotalCents ?? order.totalCents)
  );
}
