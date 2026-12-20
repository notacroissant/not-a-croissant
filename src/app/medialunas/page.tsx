import Link from "next/link";
import { serviceSummary } from "@/lib/storefrontIdentity";
import { getPublicDelivery, getSiteMedia } from "@/lib/firebase/siteMediaServer";
import { getServerLocale } from "@/lib/i18n/server";
import { getPublicCatalog } from "@/lib/publicCatalogServer";
import { canonicalUrl, localeHref, productPath, seoMetadata } from "@/lib/seo";
import { priceLabel, productName } from "@/lib/catalog";
import { HalfHint } from "@/components/ProductNotes";
import PublicSeoPage from "@/components/PublicSeoPage";
import SeoProductPhoto from "@/components/SeoProductPhoto";
import SeoJsonLd from "@/components/SeoJsonLd";
export const dynamic = "force-dynamic";
export async function generateMetadata() {
  const [locale, media] = await Promise.all([getServerLocale(), getSiteMedia()]);
  return seoMetadata("/medialunas", locale,
    locale === "es" ? "Medialunas clásicas y rellenas en NYC | Not a Croissant" : "Classic & Filled Medialunas in NYC | Not a Croissant",
    locale === "es" ? "Descubre las medialunas de Not a Croissant, sus formatos y precios actuales. Hechas a mano en Nueva York. Consulta las opciones de pedido disponibles." : "Explore Not a Croissant's handmade Argentine medialunas in New York City. See current flavors, pack sizes and prices, then choose your order online.", media.heroUrl);
}
export default async function MedialunasPage() {
  const [locale, catalog, schedule] = await Promise.all([getServerLocale(), getPublicCatalog(), getPublicDelivery()]);
  if (!catalog) throw new Error("Public catalog temporarily unavailable");
  const es = locale === "es";
  return <PublicSeoPage locale={locale}>
    <span className="brand-eyebrow">NOT A CROISSANT · NYC</span>
    <h1>{es ? "Medialunas hechas en Nueva York." : "Medialunas, made in New York."}</h1>
    <p>{es ? "Medialunas argentinas por encargo. Los precios de la carta son al público." : "Argentine medialunas made to order. The menu shows retail prices."} {serviceSummary(locale, schedule)}</p>
    <Link href={localeHref("/app", locale)} className="btn btn-primary">{es ? "Hacer un pedido" : "Order online"}</Link>
    <Link className="seo-inquiry-link" href={localeHref("/catering", locale)}>{es ? "Cotización para cafeterías" : "Wholesale quotes for cafés"} →</Link>
    <div className="seo-public-grid">{catalog.products.map(p => <article key={p.id} className="seo-public-card">
      <Link href={localeHref(productPath(p), locale)}><SeoProductPhoto frozen={p.id === "cz"} src={p.imageUrl} alt={productName(p, locale)} /><h2>{productName(p, locale)}</h2></Link>
      <p>{priceLabel(p, locale)}</p>
      <HalfHint product={p} locale={locale} />
      {p.stock === 0 && <p>{es ? "Temporalmente agotado" : "Currently sold out"}</p>}
      <Link href={localeHref(productPath(p), locale)}>{es ? "Ver formatos y detalles" : "See sizes and details"} →</Link>
    </article>)}</div>
    <SeoJsonLd value={{ "@context": "https://schema.org", "@type": "ItemList", itemListElement: catalog.products.map((p, index) => ({ "@type": "ListItem", position: index + 1, name: productName(p, locale), url: canonicalUrl(productPath(p), locale) })) }} />
  </PublicSeoPage>;
}
