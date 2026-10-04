/** Versioned wording shared by checkout and the server-side consent receipt. */
export const SMS_CONSENT_VERSION = "order-sms-2026-10-04";
export const smsDisclosure = {
  en: "I agree to receive automated order-related SMS messages from Not a Croissant at the number provided: private order links, payment instructions, receipt reminders, and pickup or delivery updates. Message frequency varies by order. Message and data rates may apply. Reply STOP to unsubscribe or HELP for help. Consent is not a condition of purchase. No marketing messages.",
  es: "Acepto recibir SMS automáticos de Not a Croissant sobre mi pedido en el número indicado: enlaces privados, instrucciones de pago, recordatorios del comprobante y avisos de recogida o entrega. La frecuencia varía según el pedido. Pueden aplicarse cargos por mensajes y datos. Responde STOP para darte de baja o HELP para obtener ayuda. El consentimiento no es condición de compra. No se enviará publicidad.",
};

export function orderSmsConsent(value: unknown, phone: string | null, locale: unknown, source: string, now: number) {
  if (value !== undefined && typeof value !== "boolean") throw new Error("Consentimiento SMS inválido.");
  if (value !== true) return null;
  const raw = (phone || "").trim();
  const digits = raw.replace(/\D/g, "");
  const normalized = raw.startsWith("+") ? `+${digits}` : digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits.startsWith("1") ? `+${digits}` : "";
  if (!/^[+][1-9]\d{7,14}$/.test(normalized) || /[^\d\s()+.-]/.test(raw)) throw new Error("Revisa el móvil para SMS e incluye el código de país si no es de EE. UU.");
  const language = locale === "en" ? "en" : "es";
  return { optedIn: true as const, phone: normalized, capturedAt: now, version: SMS_CONSENT_VERSION, locale: language, source, disclosure: smsDisclosure[language], purpose: "order-updates" as const };
}
export type OrderSmsConsent = NonNullable<ReturnType<typeof orderSmsConsent>>;
