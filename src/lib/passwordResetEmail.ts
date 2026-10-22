import "server-only";
import { randomUUID } from "node:crypto";
import { escapeHtml, fromHeader, htmlToText, shell } from "./email";
import type { Locale } from "./i18n";
import { validatePasswordResetLink } from "./passwordReset";

const SEND_TIMEOUT_MS = 15_000;
const ADDRESS = /^[^\s@<>,;:]+@[^\s@<>,;:]+\.[^\s@<>,;:]+$/;

/** One mailbox only; never accept injected headers or recipient lists. */
function mailbox(raw: string): string | null {
  // eslint-disable-next-line no-control-regex -- Reject control characters in untrusted input.
  if (!raw || raw.length > 512 || /[\x00-\x1f\x7f]/.test(raw)) return null;
  const match = raw.trim().match(/^(?:[^<>]*<([^<>]+)>|([^<>]+))$/);
  const address = (match?.[1] ?? match?.[2] ?? "").trim();
  return address.length <= 254 && ADDRESS.test(address) ? address : null;
}

function mailConfiguration() {
  const key = process.env.RESEND_API_KEY?.trim() ?? "";
  const rawFrom = process.env.RESEND_FROM?.trim() ?? "";
  const replyTo = process.env.RESEND_REPLY_TO?.trim() || (process.env.ADMIN_EMAILS ?? "").split(",")[0]?.trim() || "";
  // eslint-disable-next-line no-control-regex -- Reject control characters in untrusted input.
  if (!key || /[\s\x00-\x1f\x7f]/.test(key) || !mailbox(rawFrom) || (replyTo && !mailbox(replyTo))) return null;
  return { key, from: fromHeader(rawFrom), replyTo };
}

/** Safe preflight for the public API, before looking up an account. No I/O. */
export function isPasswordResetMailConfigured(): boolean {
  return mailConfiguration() !== null;
}

/** Only the Firebase action URL generated and validated by our server is used. */
export function passwordResetEmail(resetUrl: string, locale: Locale) {
  let valid = false;
  try { valid = validatePasswordResetLink(resetUrl, locale); } catch { /* Never expose the rejected URL in an error. */ }
  if (!valid) throw new Error("Invalid password reset link");
  const href = escapeHtml(resetUrl);
  const en = locale === "en";
  return {
    locale,
    subject: en ? "Reset your password · Not a Croissant" : "Restablece tu contraseña · Not a Croissant",
    preview: en ? "Create a new password for your Not a Croissant account." : "Crea una nueva contraseña para tu cuenta de Not a Croissant.",
    footerNote: en
      ? "You received this email because a password reset was requested for your account."
      : "Este correo se envió porque se solicitó restablecer la contraseña de tu cuenta.",
    body: `<h1 style="margin:0 0 18px;font-size:24px;line-height:1.25;font-weight:800;color:#490000">${en ? "Reset your password" : "Restablece tu contraseña"}</h1>
      <p style="margin:0 0 16px">${en ? "We received a request to reset the password for your Not a Croissant account." : "Recibimos una solicitud para restablecer la contraseña de tu cuenta de Not a Croissant."}</p>
      <p style="margin:0 0 22px">${en ? "Use the button below to choose a new password." : "Pulsa el botón para elegir una nueva contraseña."}</p>
      <p style="margin:0 0 24px"><a href="${href}" style="display:inline-block;max-width:100%;box-sizing:border-box;background:#490000;color:#F6DDBE;text-decoration:none;font-weight:700;font-size:14px;line-height:1.4;padding:13px 22px;border-radius:999px;text-align:center">${en ? "Create new password" : "Crear nueva contraseña"}</a></p>
      <p style="margin:0 0 22px;font-size:13px;line-height:1.6;color:#6d4d42">${en ? "If you did not request this change, you can ignore this email. Your password will stay the same." : "Si no solicitaste este cambio, puedes ignorar este correo. Tu contraseña seguirá siendo la misma."}</p>
      <p style="margin:0;font-size:12px;line-height:1.6;color:#6d4d42;word-break:break-word;overflow-wrap:anywhere">${en ? "Button not opening?" : "¿No se abre el botón?"} <a href="${href}" style="color:#490000;text-decoration:underline;word-break:break-word;overflow-wrap:anywhere">${en ? "Open the password reset link" : "Abre el enlace de recuperación"}</a>.</p>`,
  };
}

/**
 * Password reset URLs contain an account-recovery secret. Send directly to the
 * mail provider; sendEmail/sendTrackedEmail persist their full payload in
 * Firestore and must never be used for this message. Logs are fixed codes only.
 */
export async function sendPasswordResetMail({ to, locale, resetUrl }: { to: string; locale: Locale; resetUrl: string }): Promise<boolean> {
  const configuration = mailConfiguration();
  if (!configuration) {
    console.error("[password-reset-email] configuration_unavailable");
    return false;
  }
  const recipient = typeof to === "string" ? to.trim() : "";
  if (!ADDRESS.test(recipient) || mailbox(recipient) !== recipient) {
    console.error("[password-reset-email] invalid_message");
    return false;
  }
  let mail: ReturnType<typeof passwordResetEmail>;
  try { mail = passwordResetEmail(resetUrl, locale); }
  catch {
    console.error("[password-reset-email] invalid_message");
    return false;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${configuration.key}`,
        "Content-Type": "application/json",
        "Idempotency-Key": `password-reset-${randomUUID()}`,
      },
      body: JSON.stringify({
        from: configuration.from,
        to: recipient,
        subject: mail.subject,
        html: shell(mail.body, mail.preview, locale, mail.footerNote),
        text: htmlToText(`${mail.body}<p>${escapeHtml(mail.footerNote)}</p>`),
        ...(configuration.replyTo ? { reply_to: configuration.replyTo } : {}),
      }),
      signal: controller.signal,
      redirect: "error",
      cache: "no-store",
    });
    // Provider error bodies can echo the recipient or recovery URL. Do not
    // parse, persist or log them, nor any thrown error object.
    if (!response.ok) {
      console.error("[password-reset-email] provider_rejected");
      return false;
    }
    const data: unknown = await response.json().catch(() => null);
    if (data && typeof data === "object" && "id" in data && typeof data.id === "string" && data.id.trim()) return true;
    console.error("[password-reset-email] provider_unconfirmed");
    return false;
  } catch {
    console.error("[password-reset-email] send_failed");
    return false;
  } finally {
    clearTimeout(timer);
  }
}
