import { formatPhoneDisplay } from "./phone";

/** Build a wa.me link from a phone number (+ optional prefilled message). Null if no usable number. */
export function waLink(phone: string | null | undefined, text?: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return null;
  const q = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${digits}${q}`;
}


/** Public business contact, never the customer's phone or a private order URL. */
export const NOT_WHATSAPP_PHONE = "+19144547959";
export const NOT_WHATSAPP_DISPLAY = "+" + formatPhoneDisplay(NOT_WHATSAPP_PHONE.slice(1));
export function orderWhatsappLink(orderNum: string, locale: "es" | "en") {
  const reference = String(orderNum).trim().slice(0, 80);
  if (!reference) return waLink(NOT_WHATSAPP_PHONE, locale === "en"
    ? "Hi NOT! I need help with an order."
    : "¡Hola, NOT! Necesito ayuda con un pedido.")!;
  const text = locale === "en"
    ? `Hi NOT! I have a question about my order ${reference}.`
    : `¡Hola, NOT! Tengo una consulta sobre mi pedido ${reference}.`;
  return waLink(NOT_WHATSAPP_PHONE, text)!;
}
