import { NextResponse } from "next/server";
import { normalizeLocale, type Locale } from "@/lib/i18n";
import { sendEmail, newsletterWelcomeEmail } from "@/lib/email";
import { NEWSLETTER_PAGE_HEADERS, newsletterActionHtml } from "@/lib/newsletter";
import { confirmNewsletterSubscription, inspectNewsletterConfirmation, markNewsletterLifecycleEnqueued, newsletterRecipientHash, type NewsletterConfirmationResult } from "@/lib/newsletterServer";
import { unsubscribeUrl } from "@/lib/unsubscribe";
import { clientIp, rateLimit } from "@/lib/rateLimit";

export const runtime = "nodejs";

function page(locale: Locale, state: NewsletterConfirmationResult["state"], token = "") {
  const en = locale === "en";
  if (state === "ready") return new NextResponse(newsletterActionHtml({
    locale,
    title: en ? "Confirm your subscription" : "Confirma tu suscripción",
    message: en ? "Choose Confirm to receive news about new flavors and special batches. You can unsubscribe at any time. Opening this page has not subscribed you." : "Pulsa Confirmar para recibir novedades sobre sabores y horneadas especiales. Podrás darte de baja cuando quieras. Abrir esta página no te ha suscrito.",
    action: "/api/newsletter/confirm",
    button: en ? "Confirm subscription" : "Confirmar suscripción",
    fields: { token, lang: locale },
  }), { headers: NEWSLETTER_PAGE_HEADERS });
  if (state === "confirmed" || state === "already-confirmed") return new NextResponse(newsletterActionHtml({
    locale,
    title: en ? "Subscription confirmed" : "Suscripción confirmada",
    message: en ? "You are on the list for Not a Croissant updates. Every marketing email includes an unsubscribe link." : "Ya estás en la lista de novedades de Not a Croissant. Todos los correos de marketing incluyen un enlace para darte de baja.",
  }), { headers: NEWSLETTER_PAGE_HEADERS });
  return new NextResponse(newsletterActionHtml({
    locale,
    title: en ? "We could not confirm this link" : "No pudimos confirmar este enlace",
    message: state === "expired"
      ? (en ? "This link has expired. Submit the subscription form again to request a new one." : "El enlace ha vencido. Vuelve al formulario de suscripción para solicitar uno nuevo.")
      : (en ? "The link is incomplete, has been replaced, or this address cannot subscribe. Your subscription has not changed." : "El enlace está incompleto, fue reemplazado o esta dirección no puede suscribirse. No hemos cambiado tu suscripción."),
  }), { status: state === "expired" ? 410 : 400, headers: NEWSLETTER_PAGE_HEADERS });
}

function unavailable(locale: Locale, status = 503, retryAfter?: number) {
  return new NextResponse(newsletterActionHtml({
    locale,
    title: locale === "en" ? "Please try again" : "Vuelve a intentarlo",
    message: locale === "en" ? "We could not confirm your subscription right now. Please use this link again in a few minutes." : "No pudimos confirmar tu suscripción ahora. Vuelve a utilizar este enlace dentro de unos minutos.",
  }), { status, headers: { ...NEWSLETTER_PAGE_HEADERS, ...(retryAfter ? { "Retry-After": String(retryAfter) } : {}) } });
}

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const token = params.get("token") || "";
  const locale = normalizeLocale(params.get("lang")) ?? normalizeLocale(req.headers.get("accept-language")) ?? "es";
  try {
    const result = await inspectNewsletterConfirmation(token);
    return page(result.state === "invalid" ? locale : result.locale, result.state, token);
  } catch { return unavailable(locale); }
}

export async function POST(req: Request) {
  let locale: Locale = normalizeLocale(req.headers.get("accept-language")) ?? "es";
  let token: string;
  try {
    const raw = await req.text();
    if (raw.length > 4096) return page(locale, "invalid");
    if (req.headers.get("content-type")?.includes("application/json")) {
      const body: unknown = JSON.parse(raw);
      if (!body || typeof body !== "object" || !("token" in body) || typeof body.token !== "string") return page(locale, "invalid");
      token = body.token;
      locale = "lang" in body && typeof body.lang === "string" ? normalizeLocale(body.lang) ?? locale : locale;
    } else {
      const body = new URLSearchParams(raw);
      token = body.get("token") || "";
      locale = normalizeLocale(body.get("lang")) ?? locale;
    }
  } catch { return page(locale, "invalid"); }
  const limit = await rateLimit(`newsletter-confirm:${newsletterRecipientHash(clientIp(req))}`, 30, 10 * 60 * 1000);
  if (!limit.ok) return unavailable(locale, 429, limit.retryAfterSec);
  try {
    const result = await confirmNewsletterSubscription(token);
    if (result.welcome) {
      // The activation remains valid if the optional welcome email fails. Its
      // named delivery can be retried without activating/sending twice.
      const accepted = await sendEmail({
        to: result.welcome.email,
        ...newsletterWelcomeEmail(result.welcome.locale),
        unsubscribeUrl: unsubscribeUrl(result.welcome.email, result.welcome.locale),
        dedupeKey: result.welcome.dedupeKey,
        newsletter: { kind: "marketing", confirmationId: result.welcome.confirmationId },
      }).catch(() => { console.error("[newsletter] welcome delivery deferred"); });
      if (accepted && result.welcome.lifecycleId) await markNewsletterLifecycleEnqueued(result.welcome.lifecycleId).catch(() => { console.error("[newsletter] lifecycle acknowledgement deferred"); });
    }
    return page(result.state === "invalid" ? locale : result.locale, result.state);
  } catch {
    console.error("[newsletter] confirmation unavailable");
    return unavailable(locale);
  }
}
