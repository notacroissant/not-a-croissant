import type { Metadata } from "next";
import type { Product } from "@/lib/types";
import type { Locale } from "@/lib/i18n";

// SEO URLs must never inherit localhost, preview hosts or payment parameters.
export const SEO_ORIGIN = "https://www.notacroissant.com";
export const SEO_PATHS = ["/", "/app", "/medialunas", "/catering", "/bake-at-home"] as const;
export const STORE_ID = SEO_ORIGIN + "/#organization";
export function isSeoPage(path: string): boolean {
  return (SEO_PATHS as readonly string[]).includes(path) || /^\/products\/[^/]+$/.test(path);
}
export function localeHref(path: string, locale: Locale): string {
  const url = new URL(path, SEO_ORIGIN);
  if (url.origin !== SEO_ORIGIN) throw new Error("Expected an internal URL");
  url.searchParams.set("lang", locale);
  return `${url.pathname}${url.search}${url.hash}`;
}
export function canonicalUrl(path: string, locale: Locale): string {
  return SEO_ORIGIN + localeHref(new URL(path, SEO_ORIGIN).pathname, locale);
}
export function languageAlternates(path: string) {
  return { en: canonicalUrl(path, "en"), es: canonicalUrl(path, "es"), "x-default": canonicalUrl(path, "en") };
}
export function productPath(product: Pick<Product, "id">): string {
  return `/products/${encodeURIComponent(product.id)}`;
}
export function safeImage(value: string | null | undefined): string | undefined {
  if (!value) return undefined;
  try { const url = new URL(value, SEO_ORIGIN); return ["https:", "http:"].includes(url.protocol) ? url.href : undefined; } catch { return undefined; }
}
export function seoMetadata(path: string, locale: Locale, title: string, description: string, image?: string | null): Metadata {
  const url = canonicalUrl(path, locale);
  const picture = safeImage(image) || `${SEO_ORIGIN}/icon-512.png`;
  return {
    title, description, metadataBase: new URL(SEO_ORIGIN),
    alternates: { canonical: url, languages: languageAlternates(path) },
    robots: { index: process.env.VERCEL_ENV !== "preview", follow: true, googleBot: { "max-image-preview": "large" } },
    openGraph: { title, description, url, siteName: "Not a Croissant", type: "website", locale: locale === "es" ? "es_US" : "en_US", alternateLocale: [locale === "es" ? "en_US" : "es_US"], images: [{ url: picture, alt: title }] },
    twitter: { card: "summary_large_image", title, description, images: [picture] },
  };
}
// Only the confirmed variety, filling and frozen/baked format are described.
// No invented allergens, ingredients, storage times or baking instructions.
const PRODUCT_COPY: Record<string, { en: string; es: string }> = {
  "clasicas-fresh": {
    en: "The original NOT. Our classic medialuna, handmade in New York. No filling, no distractions. Start with the one that started it all.",
    es: "La original de NOT. Nuestra medialuna clásica, hecha a mano en Nueva York. Sin relleno y sin distracciones. Empieza por la que lo empezó todo.",
  },
  "clasicas-frozen": {
    en: "Our classics, frozen for you to bake at home. Allow about 5–6 hours for proofing before baking.",
    es: "Las clásicas de NOT, congeladas para hornear en casa. Calcula unas 5–6 horas de levado antes de hornear.",
  },
  "rellenas-dulce-de-leche": {
    en: "For the dulce de leche crowd. A handmade NOT medialuna with dulce de leche filling. Sweet, unapologetic, and definitely not a croissant.",
    es: "Para los del dulce de leche. Una medialuna de NOT hecha a mano y rellena de dulce de leche. Dulce, sin disculpas y nada de croissant.",
  },
  "rellenas-jamon-queso": {
    en: "Team savory? This one's yours. Our handmade medialuna filled with ham and cheese. Made in New York, for a different kind of pastry craving.",
    es: "¿Eres de salado? Esta es la tuya. Nuestra medialuna hecha a mano, rellena de jamón y queso. Hecha en Nueva York para un antojo diferente.",
  },
  "rellenas-crema-pastelera": {
    en: "Pastry cream, meet medialuna. Our handmade NOT medialuna with pastry cream filling. Choose your pack; we'll handle the baking.",
    es: "Crema pastelera, te presentamos a la medialuna. Nuestra medialuna de NOT hecha a mano y rellena de crema pastelera. Tú eliges el formato; nosotros horneamos.",
  },
};
export function productDescription(product: Product, locale: Locale): string {
  const copy = PRODUCT_COPY[product.slug];
  return copy?.[locale] ?? (locale === "es"
    ? `${product.nameEs} de Not a Croissant en Nueva York. Consulta los formatos, precios y opciones de recogida o entrega disponibles para tu pedido.`
    : `${product.nameEn} from Not a Croissant in New York City. Explore pack sizes, current prices, and available pickup or delivery options.`);
}
export function packOffers(product: Product, locale: Locale) {
  const es = locale === "es";
  const packs: { name: string; quantity: number; cents: number }[] = [];
  if (product.unit === "dozen") {
    if (product.halfDozenPriceCents && product.halfDozenPriceCents > 0) packs.push({ name: es ? "Media docena (6)" : "Half dozen (6)", quantity: 6, cents: product.halfDozenPriceCents });
    packs.push({ name: es ? "Docena (12)" : "Dozen (12)", quantity: 12, cents: product.priceCents });
  } else {
    const minimum = Math.max(1, Math.ceil(product.minQty || 1));
    packs.push({ name: es ? `${minimum} unidad${minimum === 1 ? "" : "es"}` : `${minimum} piece${minimum === 1 ? "" : "s"}`, quantity: minimum, cents: minimum * product.priceCents });
    if (minimum <= 12 && product.dozenPriceCents && product.dozenPriceCents > 0) packs.push({ name: es ? "Docena (12)" : "Dozen (12)", quantity: 12, cents: product.dozenPriceCents });
  }
  return packs.filter(pack => Number.isFinite(pack.cents) && pack.cents > 0);
}
export function productJsonLd(product: Product, locale: Locale) {
  const url = canonicalUrl(productPath(product), locale);
  const image = safeImage(product.imageUrl);
  return {
    "@context": "https://schema.org", "@type": "Product", "@id": `${url}#product`,
    name: locale === "es" ? product.nameEs : product.nameEn,
    description: productDescription(product, locale), url, sku: product.id,
    ...(image ? { image: [image] } : {}), brand: { "@type": "Brand", name: "Not a Croissant" },
    offers: packOffers(product, locale).map(pack => ({
      "@type": "Offer", name: pack.name, price: (pack.cents / 100).toFixed(2), priceCurrency: "USD", url,
      availability: product.stock === 0 ? "https://schema.org/OutOfStock" : "https://schema.org/PreOrder",
      eligibleQuantity: { "@type": "QuantitativeValue", value: pack.quantity, unitCode: "C62" },
      seller: { "@type": "OnlineStore", "@id": STORE_ID, name: "Not a Croissant", url: SEO_ORIGIN },
    })),
  };
}
export function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
