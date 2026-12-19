import { orderDeliveryWindow } from "./serviceSchedule";
import type { Order } from "./types";
import { hasCurrentWhatsappConsent } from "./whatsappConsent";
import { normalizeWhatsappPhone } from "./whatsappWorkspace";
import templates from "./whatsappCoordinationTemplates.json";

export type CoordinationLocale = "en" | "es";
export type CoordinationPreview = {
  locale: CoordinationLocale | null; body: string; phone: string | null;
  previewKey: string; threadId: string | null; canSend: boolean; reason: string;
  lastStatus?: string;
};
// Template variables must not contain line breaks or control characters.
// eslint-disable-next-line no-control-regex
const clean = (value: unknown, max: number) => String(value ?? "").replace(/[\s\u0000-\u001f]+/g, " ").replace(/[{}]/g, "").trim().slice(0, max);

/** Customer language, never the staff interface language or a guessed language. */
export function coordinationMessage(order: Order) {
  const locale = order.locale === "en" || order.locale === "es" ? order.locale
    : hasCurrentWhatsappConsent(order) ? order.whatsappConsent!.locale : null;
  const phone = normalizeWhatsappPhone(order.customerPhone);
  if (!locale) return { locale: null, phone, body: "", variables: null };
  const variables = {
    "1": clean(order.customerName, 80) || (locale === "es" ? "cliente" : "there"),
    "2": order.fulfillment === "delivery" ? (locale === "es" ? "la entrega" : "delivery") : (locale === "es" ? "la recogida" : "pickup"),
    "3": clean(order.orderNum || order.id, 80),
  };
  return { locale, phone, variables, body: templates[locale].body.replace(/\{\{([123])\}\}/g, (_, key: keyof typeof variables) => variables[key]) };
}

export function coordinationOrderBlocker(order: Order): string {
  if (orderDeliveryWindow(order)) return "El pedido tiene horario fijo de reparto.";
  if (order.cancelledAt || order.paymentStatus === "refunded" || order.status >= 4) return "Este pedido ya está cerrado. Puedes revisar su conversación.";
  const message = coordinationMessage(order);
  if (!message.phone) return "Falta un teléfono válido. Puedes contactar por correo.";
  if (!message.locale) return "No consta el idioma del cliente en este pedido. Revísalo antes de enviar.";
  if (!["pickup", "delivery"].includes(order.fulfillment)) return "Revisa si este pedido es para recoger o para delivery.";
  if (order.notificationChannel !== "whatsapp" || !hasCurrentWhatsappConsent(order)) return "El cliente no aceptó avisos de este pedido por WhatsApp para este número. Usa correo o llamada.";
  return "";
}
