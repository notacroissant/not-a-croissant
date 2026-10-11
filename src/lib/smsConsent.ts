/** The UI and the server receipt use the same versioned disclosure. */
export const SMS_CONSENT_VERSION = "order-sms-2026-10-11";
export const smsDisclosure = {
  en: "I agree to receive automated order-related SMS messages from Not a Croissant at the mobile number provided: order confirmations, private order links, payment instructions and reminders, and pickup or delivery updates. Message frequency varies by order. Message and data rates may apply. Reply STOP to unsubscribe or HELP for help. Consent is not a condition of purchase. No marketing messages.",
  es: "Acepto recibir SMS automáticos de Not a Croissant sobre mi pedido en el móvil indicado: confirmaciones, enlaces privados, instrucciones y recordatorios de pago, y avisos de recogida o entrega. La frecuencia varía según el pedido. Pueden aplicarse cargos por mensajes y datos. Responde STOP para darte de baja o HELP para obtener ayuda. El consentimiento no es condición de compra. No se enviará publicidad.",
};

export type OrderSmsConsent = {
  optedIn: true;
  phone: string;
  capturedAt: number;
  version: string;
  locale: "es" | "en";
  source: string;
  disclosure: string;
  purpose: "order-updates";
};

/** NANP (+1) numbering only; extensions and ambiguous international numbers are rejected. */
export function normalizeSmsPhone(value: string | null): string | null {
  const raw = (value || "").trim();
  if (!raw || (raw.match(/\+/g) || []).length > 1 || /[^\d\s()+.-]/.test(raw) || (raw.includes("+") && !raw.startsWith("+"))) return null;
  const digits = raw.replace(/\D/g, "");
  const number = digits.length === 10 && !raw.startsWith("+") ? `1${digits}` : digits;
  return /^1[2-9]\d{2}[2-9]\d{6}$/.test(number) ? `+${number}` : null;
}

/** Old tabs and old receipts cannot opt a customer into the restored service. */
export function orderSmsConsent(value: unknown, phone: string | null, locale: unknown, source: string, now: number, version?: unknown): OrderSmsConsent | null {
  if (version === undefined) return null;
  if (version !== SMS_CONSENT_VERSION || typeof value !== "boolean") throw new Error("Actualiza el formulario para revisar el consentimiento SMS.");
  if (!value) return null;
  const normalized = normalizeSmsPhone(phone);
  if (!normalized) throw new Error("Revisa el móvil para SMS: utiliza un móvil con prefijo +1 sin extensión, o desmarca la casilla para continuar por correo.");
  if (locale !== "es" && locale !== "en") throw new Error("Idioma del consentimiento SMS inválido.");
  return { optedIn: true, phone: normalized, capturedAt: now, version: SMS_CONSENT_VERSION, locale, source, disclosure: smsDisclosure[locale], purpose: "order-updates" };
}
