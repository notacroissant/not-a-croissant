import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { SEO_ORIGIN } from "@/lib/seo";
export const dynamic = "force-dynamic";
export default async function robots(): Promise<MetadataRoute.Robots> {
  const host = (await headers()).get("host")?.split(":")[0];
  if (process.env.VERCEL_ENV === "preview" || (host && !["www.notacroissant.com", "notacroissant.com", "localhost"].includes(host))) return { rules: { userAgent: "*", disallow: "/" } };
  // Let crawlers read the noindex response on account/checkout routes.
  // robots.txt is not authentication and must not replace access controls.
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/__/"] }, sitemap: `${SEO_ORIGIN}/sitemap.xml` };
}
