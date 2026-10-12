import type { MetadataRoute } from "next";
import { canonicalUrl, languageAlternates, productPath, SEO_PATHS, safeImage } from "@/lib/seo";
import { getPublicCatalog } from "@/lib/publicCatalogServer";
export const dynamic = "force-dynamic";
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const catalog = await getPublicCatalog();
  if (!catalog) throw new Error("Public catalog temporarily unavailable");
  const routes = [...SEO_PATHS, ...catalog.products.map(productPath)];
  return routes.flatMap(path => (["en", "es"] as const).map(locale => {
    const product = catalog.products.find(p => productPath(p) === path);
    const image = safeImage(product?.imageUrl);
    return { url: canonicalUrl(path, locale), alternates: { languages: languageAlternates(path) }, ...(image ? { images: [image] } : {}) };
  }));
}
