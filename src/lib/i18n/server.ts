import "server-only";
import { cookies, headers } from "next/headers";
import { resolveLocale, type Locale } from "./index";

/**
 * Resolve the locale for public server components (landing, legal pages):
 * the `nac_locale` cookie (set by the language toggle) → Accept-Language → default.
 */
export async function getServerLocale(): Promise<Locale> {
  let cookie: string | null = null;
  let accept: string | null = null;
  try {
    cookie = (await cookies()).get("nac_locale")?.value ?? null;
  } catch {
    /* cookies() unavailable (e.g. static context) */
  }
  try {
    accept = (await headers()).get("accept-language");
  } catch {
    /* ignore */
  }
  return resolveLocale({ stored: cookie, navigator: accept });
}
