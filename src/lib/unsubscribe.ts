import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { siteBaseUrl } from "./site";
import type { Locale } from "./i18n";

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
export function newsletterSigningKey(): string {
  return process.env.UNSUBSCRIBE_SECRET || process.env.RESEND_API_KEY || "";
}

export function validNewsletterCampaignId(value: string): boolean {
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
}

export function signEmail(email: string, secret = newsletterSigningKey(), campaignId?: string): string {
  if (!secret) return "";
  if (campaignId && !validNewsletterCampaignId(campaignId)) return "";
  const normalized = email.trim().toLowerCase();
  const value = campaignId ? JSON.stringify(["newsletter-unsubscribe:v2", normalized, campaignId]) : normalized;
  return createHmac("sha256", secret).update(value).digest("hex").slice(0, 32);
}

/** Constant-time check, so the token can't be guessed a character at a time. */
export function verifyEmail(email: string, token: string, secret = newsletterSigningKey(), campaignId?: string): boolean {
  if (!/^[a-f0-9]{32}$/.test(token)) return false;
  const want = signEmail(email, secret, campaignId);
  if (!want || !token || want.length !== token.length) return false;
  try {
    return timingSafeEqual(Buffer.from(want), Buffer.from(token));
  } catch {
    return false;
  }
}

/** Existing links may have been signed with the provider key before a dedicated secret was configured. */
export function verifyUnsubscribe(email: string, token: string, campaignId?: string): boolean {
  if (campaignId && !validNewsletterCampaignId(campaignId)) return false;
  const keys = [...new Set([newsletterSigningKey(), process.env.RESEND_API_KEY || ""].filter(Boolean))];
  return keys.some(secret => verifyEmail(email, token, secret, campaignId));
}

/** The full URL that goes in the List-Unsubscribe header and the footer link. */
export function unsubscribeUrl(email: string, locale: Locale = "es", campaignId?: string): string {
  const t = signEmail(email, newsletterSigningKey(), campaignId);
  if (!t) return "";
  const url = new URL("/api/unsubscribe", siteBaseUrl());
  url.searchParams.set("e", email.trim().toLowerCase());
  url.searchParams.set("t", t);
  url.searchParams.set("lang", locale);
  if (campaignId) url.searchParams.set("c", campaignId);
  return url.toString();
}

export function confirmationToken(id: string, secret = newsletterSigningKey()): string {
  if (!secret || !/^[a-f0-9]{32}$/.test(id)) return "";
  return `${id}.${createHmac("sha256", secret).update(`newsletter-confirmation:v1:${id}`).digest("hex")}`;
}

export function confirmationIdFromToken(token: string): string | null {
  if (!/^[a-f0-9]{32}\.[a-f0-9]{64}$/.test(token)) return null;
  const id = token.split(".")[0];
  const keys = [...new Set([newsletterSigningKey(), process.env.RESEND_API_KEY || ""].filter(Boolean))];
  return keys.some(secret => {
    const expected = confirmationToken(id, secret);
    return expected.length === token.length && timingSafeEqual(Buffer.from(expected), Buffer.from(token));
  }) ? id : null;
}
