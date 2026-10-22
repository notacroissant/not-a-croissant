import { checkShopper } from "@/lib/botProtection";
import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { sendEmail, newsletterWelcomeEmail } from "@/lib/email";
import { unsubscribeUrl } from "@/lib/unsubscribe";
import { normalizeLocale } from "@/lib/i18n";
import { clientIp, rateLimit, tooManyRequests } from "@/lib/rateLimit";

export const runtime = "nodejs";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
  const blocked = await checkShopper();
  if (blocked) return blocked;
  // Anti-spam: max 10 signups per IP every 10 minutes.
  const rl = await rateLimit(`newsletter:${clientIp(req)}`, 10, 10 * 60 * 1000);
  if (!rl.ok) return tooManyRequests(rl.retryAfterSec);

  let email: string;
  let requestedLocale: unknown;
  try {
    ({ email, locale: requestedLocale } = await req.json());
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  email = String(email ?? "").trim().toLowerCase().slice(0, 200);
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: "Email inválido" }, { status: 400 });
  }

  // Use the email as the doc id to dedupe subscriptions. Only welcome brand-new
  // subscribers (don't re-email on a repeat submit).
  const ref = adminDb().doc(`subscribers/${encodeURIComponent(email)}`);
  const existing = await ref.get();
  const locale = normalizeLocale(typeof requestedLocale === "string" ? requestedLocale : null) ?? normalizeLocale(req.headers.get("accept-language")) ?? "es";
  await ref.set({ email, locale, createdAt: FieldValue.serverTimestamp() }, { merge: true });

  if (!existing.exists) {
    const mail = newsletterWelcomeEmail(locale);
    // Con enlace de baja, como el resto de los correos de lista. Cualquiera
    // puede escribir aquí el correo de otro —esto es un formulario público— así
    // que el primer correo que reciba tiene que traer la salida puesta; si no,
    // el que llega por error se queda en la lista para siempre.
    await sendEmail({ to: email, ...mail, unsubscribeUrl: unsubscribeUrl(email) });
  }

  return NextResponse.json({ ok: true });
}

