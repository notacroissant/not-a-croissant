import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase/admin";
import { createHash } from "node:crypto";
import { verifyUnsubscribe } from "@/lib/unsubscribe";
import { normalizeLocale, type Locale } from "@/lib/i18n";
import { NEWSLETTER_PAGE_HEADERS, newsletterActionHtml, normalizeNewsletterEmail, subscriberId, subscriberLocale } from "@/lib/newsletter";
import { newsletterRecipientHash, unsubscribeNewsletter } from "@/lib/newsletterServer";
import { clientIp, rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";

function requestParams(req: Request, form = new URLSearchParams()) {
  const query = new URL(req.url).searchParams;
  const get = (name: string) => query.get(name) ?? form.get(name) ?? "";
  return {
    email: normalizeNewsletterEmail(get("e")),
    token: get("t"),
    campaignId: get("c") || undefined,
    locale: normalizeLocale(get("lang")) ?? normalizeLocale(req.headers.get("accept-language")) ?? "es" as Locale,
  };
}

function failure(locale: Locale, status: number, human = true, retryAfter?: number) {
  const message = status === 400
    ? (locale === "en" ? "The link is incomplete or invalid. Your subscription has not changed." : "El enlace está incompleto o no es válido. No hemos cambiado tu suscripción.")
    : (locale === "en" ? "We could not save your unsubscribe request. Please try this link again in a few minutes." : "No pudimos guardar la baja. Vuelve a utilizar este enlace dentro de unos minutos.");
  const extra: Record<string, string> = retryAfter ? { "Retry-After": String(retryAfter) } : {};
  return human
    ? new NextResponse(newsletterActionHtml({ locale, title: locale === "en" ? "Unsubscribe not confirmed" : "Baja sin confirmar", message }), { status, headers: { ...NEWSLETTER_PAGE_HEADERS, ...extra } })
    : NextResponse.json({ ok: false, error: message }, { status, headers: { "Cache-Control": "private, no-store", ...extra } });
}

/** Link scanners can open this page safely. Only its explicit POST changes preferences. */
export async function GET(req: Request) {
  const { email, token, campaignId, locale: requestedLocale } = requestParams(req);
  if (!email || !verifyUnsubscribe(email, token, campaignId)) return failure(requestedLocale, 400);
  try {
    const data = (await adminDb().doc(`subscribers/${subscriberId(email)}`).get()).data();
    const locale = data ? subscriberLocale(data) : requestedLocale;
    return new NextResponse(newsletterActionHtml({
      locale,
      title: locale === "en" ? "Unsubscribe from our updates" : "Dejar de recibir novedades",
      message: locale === "en" ? "Choose Unsubscribe to stop marketing emails from Not a Croissant. Your order and account messages will continue. Opening this page has not changed your preferences." : "Pulsa Darme de baja para dejar de recibir marketing de Not a Croissant. Los mensajes de tus pedidos y tu cuenta seguirán llegando. Abrir esta página no ha cambiado tus preferencias.",
      action: "/api/unsubscribe",
      button: locale === "en" ? "Unsubscribe" : "Darme de baja",
      fields: { e: email, t: token, lang: locale, human: "1", ...(campaignId ? { c: campaignId } : {}) },
    }), { headers: NEWSLETTER_PAGE_HEADERS });
  } catch { return failure(requestedLocale, 503); }
}

/** Both the confirmation form and RFC 8058 mail-client requests use POST. */
export async function POST(req: Request) {
  let form: URLSearchParams;
  let oneClick: boolean;
  try {
    const raw = await req.text();
    if (raw.length > 4096) return failure(requestParams(req).locale, 400, false);
    form = new URLSearchParams(raw);
    oneClick = form.get("List-Unsubscribe") === "One-Click";
  } catch { return failure(requestParams(req).locale, 400, false); }
  const { email, token, campaignId, locale } = requestParams(req, form);
  const human = form.get("human") === "1";
  if (!email || !verifyUnsubscribe(email, token, campaignId)) return failure(locale, 400, human);
  const limit = await rateLimit(`newsletter-unsubscribe:${newsletterRecipientHash(clientIp(req))}`, 60, 10 * 60 * 1000);
  if (!limit.ok) return failure(locale, 429, human, limit.retryAfterSec);
  try {
    const eventId = campaignId ? createHash("sha256").update(`${token}:${campaignId}`).digest("hex") : undefined;
    const row = await unsubscribeNewsletter(email, oneClick ? "one-click" : "link", { locale, campaignId, eventId });
    if (!human) return new NextResponse(null, { status: 200, headers: { "Cache-Control": "private, no-store" } });
    return new NextResponse(newsletterActionHtml({
      locale: row.locale,
      title: row.locale === "en" ? "You are unsubscribed" : "Tu baja quedó guardada",
      message: row.locale === "en" ? "You will no longer receive marketing emails from us. Your order and account messages will continue." : "No recibirás más correos de marketing nuestros. Los mensajes de tus pedidos y tu cuenta seguirán llegando.",
    }), { headers: NEWSLETTER_PAGE_HEADERS });
  } catch {
    console.error("[newsletter] unsubscribe unavailable");
    return failure(locale, 503, human);
  }
}
