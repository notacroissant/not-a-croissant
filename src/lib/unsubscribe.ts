import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { siteBaseUrl } from "./site";

/**
 * Signed unsubscribe links for the announcement list.
 *
 * The link has to work with no login — it's clicked from an inbox, sometimes by
 * Gmail itself without a human — so the address is signed. Without that, the URL
 * would be "unsubscribe anyone you can name", and someone could quietly take the
 * whole customer list off the mailing list.
 *
 * The key is derived from RESEND_API_KEY on purpose: it's server-only, high
 * entropy, and it is by definition present whenever there is an email to
 * unsubscribe from — so this needs no new configuration to be safe.
 */
function key(): string {
  return process.env.UNSUBSCRIBE_SECRET || process.env.RESEND_API_KEY || "";
}

export function signEmail(email: string, secret = key()): string {
  if (!secret) return "";
  return createHmac("sha256", secret).update(email.trim().toLowerCase()).digest("hex").slice(0, 32);
}

/** Constant-time check, so the token can't be guessed a character at a time. */
export function verifyEmail(email: string, token: string, secret = key()): boolean {
  const want = signEmail(email, secret);
  if (!want || !token || want.length !== token.length) return false;
  try {
    return timingSafeEqual(Buffer.from(want), Buffer.from(token));
  } catch {
    return false;
  }
}

/** The full URL that goes in the List-Unsubscribe header and the footer link. */
export function unsubscribeUrl(email: string): string {
  const t = signEmail(email);
  if (!t) return "";
  return `${siteBaseUrl()}/api/unsubscribe?e=${encodeURIComponent(email)}&t=${t}`;
}
