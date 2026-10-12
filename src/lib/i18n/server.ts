import "server-only";
import { cookies, headers } from "next/headers";
import { resolveLocale, type Locale } from "./index";

export async function getServerLocale(): Promise<Locale> {
  let cookie: string | null = null;
  let accept: string | null = null;
  try {
    const h = await headers();
    const explicit = h.get("x-nac-public-locale");
    if (explicit === "en" || explicit === "es") return explicit;
    accept = h.get("accept-language");
  } catch { /* Static context. */ }
  try { cookie = (await cookies()).get("nac_locale")?.value ?? null; } catch { /* Static context. */ }
  return resolveLocale({ stored: cookie, navigator: accept });
}
