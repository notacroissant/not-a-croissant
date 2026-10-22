import "server-only";
import { safeNext } from "./nav";
import { siteBaseUrl } from "./site";

export type PasswordResetLocale = "es" | "en";
export interface PasswordResetRequest { email: string; locale: PasswordResetLocale; next: string }
export interface PasswordResetConfig { siteOrigin: string; actionOrigins: string[]; emulatorOrigin?: string }

const invalidLink = () => new Error("Invalid password recovery link.");
const invalidConfig = () => new Error("Password recovery is not configured.");
const loopback = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);

/** Normalize before both the account lookup and the recipient's rate limit. */
export function passwordResetRequest(body: unknown): PasswordResetRequest | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const value = body as Record<string, unknown>;
  if (typeof value.email !== "string") return null;
  const email = value.email.trim().toLowerCase();
  // eslint-disable-next-line no-control-regex -- Reject control characters in untrusted input.
  if (email.length > 254 || /[\x00-\x1f\x7f]/.test(email) || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return null;
  const next = typeof value.next === "string" && value.next.length <= 2048 ? safeNext(value.next) : "/app";
  return { email, locale: value.locale === "en" ? "en" : "es", next };
}

/** Configuration is checked before looking up any email, so missing settings
 * cannot produce a different HTTP response for registered accounts. */
export function passwordResetConfig(): PasswordResetConfig {
  try {
    const project = (process.env.FIREBASE_ADMIN_PROJECT_ID || "").trim();
    const publicProject = (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "").trim();
    if (!/^[a-z][a-z0-9-]{2,62}$/.test(project) || (publicProject && publicProject !== project)) throw invalidConfig();
    const developmentDemo = process.env.NODE_ENV !== "production" && process.env.VERCEL_ENV !== "production" && project.startsWith("demo-");
    const site = new URL(siteBaseUrl());
    if (site.username || site.password || site.pathname !== "/" || site.search || site.hash) throw invalidConfig();
    if (site.protocol !== "https:" && !(developmentDemo && site.protocol === "http:" && loopback(site.hostname))) throw invalidConfig();

    const authDomain = (process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || `${project}.firebaseapp.com`).trim();
    const auth = new URL(`https://${authDomain}`);
    if (auth.host !== authDomain || auth.port || auth.username || auth.password || auth.pathname !== "/" || auth.search || auth.hash) throw invalidConfig();
    const config: PasswordResetConfig = {
      siteOrigin: site.origin,
      actionOrigins: [...new Set([`https://${project}.firebaseapp.com`, auth.origin])],
    };

    const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
    if (emulator) {
      const origin = new URL(`http://${emulator}`);
      if (!developmentDemo || !loopback(site.hostname) || !loopback(origin.hostname) || origin.host !== emulator || origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) throw invalidConfig();
      config.emulatorOrigin = origin.origin;
      // A demo using the emulator must never send an action to a live project.
      config.actionOrigins = [origin.origin];
    }
    return config;
  } catch { throw invalidConfig(); }
}

export function passwordResetContinueUrl(next: string, config: PasswordResetConfig): string {
  const url = new URL("/login", config.siteOrigin);
  url.searchParams.set("next", next.length <= 2048 ? safeNext(next) : "/app");
  return url.toString();
}

function parseActionLink(raw: string, config: PasswordResetConfig): URL {
  try {
    if (typeof raw !== "string" || raw.length > 8192) throw invalidLink();
    const url = new URL(raw);
    const path = url.origin === config.emulatorOrigin ? "/emulator/action" : "/__/auth/action";
    if (!config.actionOrigins.includes(url.origin) || url.pathname !== path || url.username || url.password || url.hash) throw invalidLink();
    if (url.searchParams.getAll("mode").length !== 1 || url.searchParams.get("mode") !== "resetPassword") throw invalidLink();
    for (const key of ["oobCode", "apiKey"]) {
      const values = url.searchParams.getAll(key);
      if (values.length !== 1 || !/^[A-Za-z0-9_-]{1,2048}$/.test(values[0])) throw invalidLink();
    }
    return url;
  } catch { throw invalidLink(); }
}

/** Keep Firebase's existing action handler. Only the trusted action fields are
 * retained; the locale and continuation always come from our validated input. */
export function passwordResetActionLink(generated: string, input: Pick<PasswordResetRequest, "locale" | "next">, config: PasswordResetConfig): string {
  const original = parseActionLink(generated, config);
  const url = new URL(original.pathname, original.origin);
  for (const key of ["mode", "oobCode", "apiKey"]) url.searchParams.set(key, original.searchParams.get(key)!);
  url.searchParams.set("lang", input.locale);
  url.searchParams.set("continueUrl", passwordResetContinueUrl(input.next, config));
  return url.toString();
}

/** Shared by the template and sender; no SDK, mail, database or network work. */
export function validatePasswordResetLink(raw: string, locale: PasswordResetLocale): boolean {
  try {
    const config = passwordResetConfig(), url = parseActionLink(raw, config);
    if (url.searchParams.getAll("lang").length !== 1 || url.searchParams.get("lang") !== locale) return false;
    const continuations = url.searchParams.getAll("continueUrl");
    if (continuations.length !== 1) return false;
    const continuation = new URL(continuations[0]), next = continuation.searchParams.get("next");
    if (next === null || next.length > 2048 || safeNext(next) !== next || continuations[0] !== passwordResetContinueUrl(next, config)) return false;
    return [...url.searchParams.keys()].every(key => ["mode", "oobCode", "apiKey", "lang", "continueUrl"].includes(key));
  } catch { return false; }
}
