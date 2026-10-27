import { checkShopper } from "@/lib/botProtection";
import { NextResponse } from "next/server";
import { sendEmail } from "@/lib/email";
import { namedEmailId } from "@/lib/emailDelivery";
import { adminDb } from "@/lib/firebase/admin";
import { newsletterConfirmationEmail, NEWSLETTER_CONSENT_VERSION, normalizeNewsletterEmail } from "@/lib/newsletter";
import { markNewsletterLifecycleEnqueued, newsletterRecipientHash, requestNewsletterSubscription } from "@/lib/newsletterServer";
import { unsubscribeUrl } from "@/lib/unsubscribe";
import { normalizeLocale } from "@/lib/i18n";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";

export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

export async function POST(req: Request) {
  const blocked = await checkShopper();
  if (blocked) return blocked;
  const ipLimit = await rateLimit(`newsletter:ip:${newsletterRecipientHash(clientIp(req))}`, 10, 10 * 60 * 1000);
  if (!ipLimit.ok) return tooManyRequests(ipLimit.retryAfterSec);
  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 4096) return json({ error: "Solicitud demasiado larga." }, 413);
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return json({ error: "Solicitud inválida." }, 400);
    body = value as Record<string, unknown>;
  } catch { return json({ error: "JSON inválido." }, 400); }
  const email = normalizeNewsletterEmail(body.email);
  if (!email) return json({ error: "Email inválido." }, 400);
  if (body.consentVersion !== NEWSLETTER_CONSENT_VERSION) return json({ error: "Actualiza la página y acepta la suscripción desde el formulario." }, 400);
  if (body.locale !== undefined && body.locale !== "es" && body.locale !== "en") return json({ error: "Idioma inválido." }, 400);
  const locale = normalizeLocale(typeof body.locale === "string" ? body.locale : null) ?? normalizeLocale(req.headers.get("accept-language")) ?? "es";
  const emailLimit = await rateLimit(`newsletter:email:${newsletterRecipientHash(email)}`, 3, 60 * 60 * 1000);
  if (!emailLimit.ok) return tooManyRequests(emailLimit.retryAfterSec);
  try {
    const dispatch = await requestNewsletterSubscription(email, locale);
    if (dispatch) {
      try {
        await sendEmail({
          to: dispatch.email,
          ...newsletterConfirmationEmail(dispatch.url, dispatch.locale),
          unsubscribeUrl: unsubscribeUrl(dispatch.email, dispatch.locale),
          dedupeKey: dispatch.dedupeKey,
          newsletter: { kind: "confirmation", confirmationId: dispatch.confirmationId },
        });
        const delivery = await adminDb().doc(`emailDeliveries/${namedEmailId(undefined, dispatch.dedupeKey)}`).get();
        if (delivery.exists && dispatch.lifecycleId) await markNewsletterLifecycleEnqueued(dispatch.lifecycleId);
      } catch {
        // The durable request is already committed. Recovery owns the unsent
        // task; provider failures must not reveal whether an address was active.
        console.error("[newsletter] confirmation delivery deferred");
      }
    }
    // This acknowledges the durable request, not provider acceptance. Use the
    // same response for active, pending and suppressed addresses.
    return json({ ok: true, status: "check-email" });
  } catch {
    console.error("[newsletter] subscription request unavailable");
    return json({ error: locale === "en" ? "We could not process your request. Please try again later." : "No pudimos procesar la solicitud. Inténtalo de nuevo más tarde." }, 503);
  }
}

