/**
 * The site's absolute base URL. Tolerates NEXT_PUBLIC_SITE_URL being set as a
 * bare domain (e.g. "notacroissant.com") by adding the https:// scheme, so a
 * missing protocol never breaks `new URL(...)` at build time.
 */
export function siteBaseUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  if (!raw) return "http://localhost:3000";
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}
