import { NextResponse, type NextRequest } from "next/server";
import { isSeoPage, SEO_ORIGIN } from "@/lib/seo";

// Language URLs use ?lang=es so existing checkout, account and private links
// keep their exact paths. Never redirect a user or crawler by IP/user-agent.
export function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete("x-nac-public-locale");
  headers.set("x-nac-seo-path", request.nextUrl.pathname);
  if (isSeoPage(request.nextUrl.pathname) || request.nextUrl.pathname === "/bake-at-home") {
    const explicit = request.nextUrl.searchParams.get("lang");
    const saved = request.cookies.get("nac_locale")?.value;
    const locale = explicit === "es" || explicit === "en" ? explicit : saved === "es" ? "es" : "en";
    headers.set("x-nac-public-locale", locale);
  }
  const response = NextResponse.next({ request: { headers } });
  const publicHost = request.nextUrl.hostname === new URL(SEO_ORIGIN).hostname || request.nextUrl.hostname === "notacroissant.com";
  if (!isSeoPage(request.nextUrl.pathname) || !publicHost) response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}
export const config = { matcher: ["/((?!api|_next|__|.*\\..*).*)"] };
