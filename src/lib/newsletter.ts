import type { Locale } from "./i18n";

export const NEWSLETTER_CONSENT_VERSION = "newsletter-2026-10-27-v1";
export const SUBSCRIBER_STATUSES = ["active", "pending", "unsubscribed", "suppressed"] as const;
export type SubscriberStatus = (typeof SUBSCRIBER_STATUSES)[number];
export type SubscriberData = Record<string, unknown>;

export interface SubscriberRow {
  id: string;
  email: string;
  locale: Locale;
  status: SubscriberStatus;
  createdAt: number | null;
  updatedAt: number | null;
  confirmedAt: number | null;
  unsubscribedAt: number | null;
  consentVersion: string | null;
  consentSource: string | null;
  legacy: boolean;
  suppressionReason: string | null;
}

export interface SubscriberCounts {
  active: number;
  pending: number;
  unsubscribed: number;
  suppressed: number;
  es: number;
  en: number;
}

export interface SubscribersPage {
  rows: SubscriberRow[];
  nextCursor: string | null;
  /** All documents, before the page filters. */
  total: number;
  counts: SubscriberCounts;
  activeByLocale: { es: number; en: number };
  /** False means counts are lower bounds, never a complete-list total. */
  countsComplete: boolean;
  scanned: number;
}

export interface SubscriberFilters {
  status: SubscriberStatus | "all";
  locale: Locale | "all";
  /** Case-insensitive email prefix; not an arbitrary substring. */
  q: string;
  limit: number;
  cursor: string | null;
}

const hasControlCharacters = (value: string) => [...value].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);

export function normalizeNewsletterEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length > 200 || hasControlCharacters(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  try { return encodeURIComponent(email).length <= 1500 ? email : null; }
  catch { return null; }
}

/** Keep the existing document IDs; importing old subscribers is unnecessary. */
export function subscriberId(email: string): string {
  return encodeURIComponent(email.trim().toLowerCase());
}

export function subscriberLocale(data: SubscriberData | undefined): Locale {
  return data?.locale === "en" ? "en" : "es";
}

export function newsletterTimestamp(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (value && typeof value === "object" && "toMillis" in value && typeof value.toMillis === "function") {
    const result: unknown = value.toMillis();
    return typeof result === "number" && Number.isFinite(result) ? result : null;
  }
  return null;
}

export function subscriberStatus(data: SubscriberData | undefined): SubscriberStatus {
  if (!data || !normalizeNewsletterEmail(data.email)) return "suppressed";
  if (typeof data.suppressionReason === "string" && data.suppressionReason.trim()) return "suppressed";
  // Existing records have no status or confirmation. Preserve their eligibility;
  // a new unknown/malformed status must never silently opt a person in.
  if (data.status === undefined) return "active";
  return SUBSCRIBER_STATUSES.includes(data.status as SubscriberStatus) ? data.status as SubscriberStatus : "suppressed";
}

export function isActiveSubscriber(data: SubscriberData | undefined): boolean {
  return subscriberStatus(data) === "active";
}

export function subscriberRow(id: string, data: SubscriberData): SubscriberRow {
  return {
    id,
    email: typeof data.email === "string" ? data.email : "",
    locale: subscriberLocale(data),
    status: subscriberStatus(data),
    createdAt: newsletterTimestamp(data.createdAt),
    updatedAt: newsletterTimestamp(data.updatedAt),
    confirmedAt: newsletterTimestamp(data.confirmedAt),
    unsubscribedAt: newsletterTimestamp(data.unsubscribedAt),
    consentVersion: typeof data.consentVersion === "string" ? data.consentVersion : null,
    consentSource: typeof data.consentSource === "string" ? data.consentSource : null,
    legacy: data.legacy === true || (data.legacy !== false && typeof data.consentVersion !== "string"),
    suppressionReason: typeof data.suppressionReason === "string" ? data.suppressionReason : null,
  };
}

export function parseSubscriberFilters(params: URLSearchParams): SubscriberFilters {
  const status = params.get("status") || "all";
  const locale = params.get("locale") || "all";
  const q = (params.get("q") || "").trim().toLowerCase();
  const rawLimit = params.get("limit") || "25";
  const cursor = params.get("cursor") || null;
  if ((status !== "all" && !SUBSCRIBER_STATUSES.includes(status as SubscriberStatus)) || !["all", "es", "en"].includes(locale)) throw new Error("Filtros inválidos.");
  if (q.length > 200 || /\s/.test(q) || hasControlCharacters(q) || encodeURIComponent(q).length > 1500) throw new Error("Introduce el inicio de una dirección de email.");
  if (!/^\d{1,2}$/.test(rawLimit) || Number(rawLimit) < 1 || Number(rawLimit) > 50 || (cursor && cursor.length > 4096)) throw new Error("Paginación inválida.");
  return { status: status as SubscriberFilters["status"], locale: locale as SubscriberFilters["locale"], q, limit: Number(rawLimit), cursor };
}

export function newsletterEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** This is a confirmation of an explicit request, not permission to market yet. */
export function newsletterConfirmationEmail(url: string, locale: Locale) {
  const en = locale === "en";
  return {
    locale,
    subject: en ? "Confirm your subscription — Not a Croissant" : "Confirma tu suscripción — Not a Croissant",
    preview: en ? "Confirm your email to receive our updates." : "Confirma tu email para recibir nuestras novedades.",
    footerNote: en ? "Someone requested a subscription with this address. You are not subscribed until you confirm." : "Se solicitó una suscripción con esta dirección. No recibirás novedades hasta confirmarla.",
    body: `<p>${en ? "Please confirm that you want news about new flavors and special batches from Not a Croissant." : "Confirma que quieres recibir novedades sobre sabores y horneadas especiales de Not a Croissant."}</p><p><a href="${newsletterEscape(url)}" style="display:inline-block;background:#c65d3b;color:#fff;padding:12px 22px;border-radius:24px;font-weight:700;text-decoration:none">${en ? "Confirm my subscription" : "Confirmar mi suscripción"}</a></p><p>${en ? "The link expires in 24 hours. If you did not request this, ignore this email or use the unsubscribe link below. Nothing changes just by opening the link." : "El enlace vence en 24 horas. Si no lo solicitaste, ignora este correo o utiliza el enlace de baja. Abrir el enlace por sí solo no cambia tu suscripción."}</p>`,
  };
}

/** Script-free pages for email actions: loading a URL never performs the action. */
export function newsletterActionHtml(input: { locale: Locale; title: string; message: string; action?: string; button?: string; fields?: Record<string, string> }): string {
  const { locale, title, message, action, button, fields = {} } = input;
  const form = action && button ? `<form method="post" action="${newsletterEscape(action)}">${Object.entries(fields).map(([name, value]) => `<input type="hidden" name="${newsletterEscape(name)}" value="${newsletterEscape(value)}">`).join("")}<button type="submit">${newsletterEscape(button)}</button></form>` : "";
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${newsletterEscape(title)} · Not a Croissant</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5efe4;font-family:system-ui,sans-serif;color:#3b0a0a;padding:24px;box-sizing:border-box}main{max-width:440px;background:#fffaf1;border-radius:20px;padding:32px;text-align:center}h1{font-size:25px;line-height:1.25}p{line-height:1.6}button{background:#3b0a0a;color:#fffaf1;border:0;border-radius:24px;padding:14px 24px;font:inherit;font-weight:700;cursor:pointer}button:focus-visible,a:focus-visible{outline:3px solid #c65d3b;outline-offset:4px}a{color:#3b0a0a}footer{margin-top:24px;font-size:14px}</style></head><body><main><strong>Not a Croissant</strong><h1>${newsletterEscape(title)}</h1><p>${newsletterEscape(message)}</p>${form}<footer><a href="/?lang=${locale}">${locale === "en" ? "Return to the website" : "Volver a la web"}</a></footer></main></body></html>`;
}

export const NEWSLETTER_PAGE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
