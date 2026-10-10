import { createHash } from "node:crypto";
import { after, NextResponse } from "next/server";
import { checkShopper } from "@/lib/botProtection";
import { adminAuth } from "@/lib/firebase/admin";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { passwordResetActionLink, passwordResetConfig, passwordResetContinueUrl, passwordResetRequest } from "@/lib/passwordReset";
import { isPasswordResetMailConfigured, sendPasswordResetMail } from "@/lib/passwordResetEmail";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const unavailable = () => NextResponse.json({ code: "auth/reset-unavailable", error: "La recuperación no está disponible. Espera un momento e inténtalo de nuevo." }, { status: 503, headers: { ...headers, "Retry-After": "30" } });

export async function POST(req: Request) {
  // A cross-origin form must not turn this endpoint into an email sender.
  const origin = req.headers.get("origin"), fetchSite = req.headers.get("sec-fetch-site");
  if (origin !== new URL(req.url).origin || (fetchSite && fetchSite !== "same-origin") || req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ code: "auth/unauthorized-request", error: "Abre la recuperación desde nuestra página e inténtalo de nuevo." }, { status: 403, headers });
  }
  const blocked = await checkShopper();
  if (blocked) return blocked;
  const input = passwordResetRequest(await req.json().catch(() => null));
  if (!input) return NextResponse.json({ code: "auth/invalid-email", error: "Revisa la dirección de correo." }, { status: 400, headers });

  try {
    const config = passwordResetConfig();
    if (!isPasswordResetMailConfigured()) {
      console.error("[password-reset] configuration unavailable");
      return unavailable();
    }
    // Initialize without a lookup, so an absent Admin configuration is global.
    const auth = adminAuth();
    const emailKey = hash(input.email);
    const limits: [string, number, number][] = [
      [`password-reset-ip:${hash(clientIp(req))}`, 10, 3_600_000],
      [`password-reset-email:${emailKey}`, 3, 3_600_000],
      [`password-reset-cooldown:${emailKey}`, 1, 60_000],
    ];
    for (const [key, limit, windowMs] of limits) {
      const gate = await rateLimit(key, limit, windowMs);
      if (!gate.ok) return NextResponse.json({ code: "auth/too-many-requests", error: "Espera un momento antes de pedir otro correo." }, { status: 429, headers: { ...headers, "Retry-After": String(gate.retryAfterSec) } });
    }

    // Account lookup and delivery happen after the identical accepted response.
    // Besides the body/status, send latency must not reveal whether an account
    // exists. Never persist or log an action code, email address or mail payload.
    after(async () => {
      try {
        const user = await auth.getUserByEmail(input.email);
        if (user.disabled) return;
        const generated = await auth.generatePasswordResetLink(input.email, {
          url: passwordResetContinueUrl(input.next, config), handleCodeInApp: false,
        });
        const resetUrl = passwordResetActionLink(generated, input, config);
        if (!await sendPasswordResetMail({ to: input.email, locale: input.locale, resetUrl })) console.error("[password-reset] delivery not confirmed");
      } catch (error) {
        const code = (error as { code?: string } | null)?.code;
        if (code !== "auth/user-not-found" && code !== "auth/user-disabled") console.error("[password-reset] request could not be completed");
      }
    });
    return NextResponse.json({ ok: true }, { headers });
  } catch {
    console.error("[password-reset] request unavailable");
    return unavailable();
  }
}
