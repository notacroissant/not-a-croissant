import type { MetadataRoute } from "next";
import { canonicalUrl, languageAlternates, productPath, SEO_PATHS } from "@/lib/seo";
import { getPublicCatalog } from "@/lib/publicCatalogServer";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const catalog = await getPublicCatalog();
  if (!catalog) throw new Error("Public catalog temporarily unavailable");
  const routes = [...SEO_PATHS, ...catalog.products.map(productPath)];
  // Keep this sitemap to canonical page URLs and language alternates. Firebase
  // image URLs contain ampersands which this Next.js XML serializer leaves raw.
  // Images remain discoverable in page HTML and Product JSON-LD, without making
  // the entire sitemap invalid XML or exposing any non-public catalog fields.
  return routes.flatMap(path => (["en", "es"] as const).map(locale => ({
    url: canonicalUrl(path, locale),
    alternates: { languages: languageAlternates(path) },
  })));
}
