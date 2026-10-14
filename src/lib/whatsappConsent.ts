import { normalizeWhatsappPhone } from "./whatsappWorkspace";
import type { Order } from "./types";

export const WHATSAPP_CONSENT_VERSION = "order-whatsapp-2026-10-14";
export const whatsappDisclosure = {
  en: "I agree to receive automated WhatsApp updates from Not a Croissant at the number provided about this order: receipt, confirmed date, verified payment, pickup and delivery. No promotions. Optional; consent is not required to buy. Reply STOP or BAJA in WhatsApp to stop these updates.",
  es: "Acepto recibir avisos automáticos de Not a Croissant por WhatsApp en el número indicado sobre este pedido: recepción, fecha confirmada, pago verificado, recogida y reparto. Sin publicidad. Es opcional y no es requisito para comprar. Responde STOP o BAJA en WhatsApp para dejar de recibir estos avisos.",
};
export type OrderWhatsappConsent = {
  optedIn: true; phone: string; capturedAt: number; version: string; locale: "en" | "es";
  source: string; disclosure: string; purpose: "order-updates";
};
export function orderWhatsappConsent(value: unknown, phone: unknown, locale: unknown, source: string, now: number, version: unknown): OrderWhatsappConsent | null {
  if (value === undefined && version === undefined) return null;
  if (typeof value !== "boolean" || version !== WHATSAPP_CONSENT_VERSION) throw new Error("Actualiza el formulario para revisar el consentimiento de WhatsApp.");
  if (!value) return null;
  const normalized = normalizeWhatsappPhone(phone);
  if (!normalized || (locale !== "en" && locale !== "es")) throw new Error("Revisa el teléfono y el idioma para los avisos de WhatsApp.");
  return { optedIn: true, phone: normalized, locale, source, capturedAt: now, version: WHATSAPP_CONSENT_VERSION, disclosure: whatsappDisclosure[locale], purpose: "order-updates" };
}
export function hasCurrentWhatsappConsent(order: Order) {
  const c = order.whatsappConsent;
  return !!c && c.optedIn === true && c.version === WHATSAPP_CONSENT_VERSION && c.purpose === "order-updates"
    && (c.locale === "es" || c.locale === "en") && c.disclosure === whatsappDisclosure[c.locale]
    && ["/app/checkout", "/app/order"].includes(c.source) && Number.isFinite(c.capturedAt) && c.capturedAt > 0
    && normalizeWhatsappPhone(order.customerPhone) === c.phone;
}
export function orderNotificationChannel(choice: unknown, sms: boolean, whatsapp: boolean): "sms" | "whatsapp" | "none" {
  if (choice === undefined) {
    if (whatsapp) throw new Error("Selecciona el canal para los avisos del pedido.");
    return sms ? "sms" : "none";
  }
  if (!["none", "sms", "whatsapp"].includes(String(choice)) || choice === "sms" && !sms || choice === "whatsapp" && !whatsapp || sms && whatsapp)
    throw new Error("Elige un solo canal y acepta su consentimiento para recibir avisos.");
  return choice as "none" | "sms" | "whatsapp";
}
