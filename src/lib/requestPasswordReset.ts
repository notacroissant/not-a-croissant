import { normalizeLocale } from "./i18n";
import { safeNext } from "./nav";

/** Request the branded account email; passwords and action codes never enter this request. */
export async function requestPasswordReset(email: string, locale: string, next: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch("/api/auth/password-reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim(), locale: normalizeLocale(locale) ?? "es", next: safeNext(next) }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw { code: "auth/network-request-failed" };
  }
  const data = await response.json().catch(() => null) as { ok?: unknown; code?: unknown } | null;
  if (response.ok && data?.ok === true) return;
  if (response.status === 429) throw { code: "auth/too-many-requests" };
  if (data?.code === "auth/invalid-email") throw { code: "auth/invalid-email" };
  if (data?.code === "verification_required" || data?.code === "verification_unavailable") {
    throw { code: "auth/reset-verification-required" };
  }
  throw { code: "auth/reset-unavailable" };
}
