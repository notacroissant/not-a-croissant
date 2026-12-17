import Link from "next/link";
import { notFound } from "next/navigation";
import { getServerLocale } from "@/lib/i18n/server";
import { getPublicCatalog } from "@/lib/publicCatalogServer";
import { canonicalUrl, localeHref, packOffers, productDescription, productJsonLd, productPath, seoMetadata } from "@/lib/seo";
import { productOrderHref } from "@/lib/productSelection";
import { halfNeedsMix, MIN_LEAD_HOURS, productName } from "@/lib/catalog";
import { t } from "@/lib/i18n";
import PublicSeoPage from "@/components/PublicSeoPage";
import SeoProductPhoto from "@/components/SeoProductPhoto";
import SeoJsonLd from "@/components/SeoJsonLd";
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props) {
  const [{ id }, locale, catalog] = await Promise.all([params, getServerLocale(), getPublicCatalog()]);
  const product = catalog?.products.find(p => p.id === id);
  if (!product) return { title: "Not a Croissant", robots: { index: false, follow: false } };
  return seoMetadata(productPath(product), locale, `${productName(product, locale)} in NYC | Not a Croissant`, productDescription(product, locale), product.imageUrl);
}
export default async function ProductPage({ params }: Props) {
  const [{ id }, locale, catalog] = await Promise.all([params, getServerLocale(), getPublicCatalog()]);
  if (!catalog) throw new Error("Public catalog temporarily unavailable");
  const product = catalog.products.find(p => p.id === id);
  if (!product) notFound();
  const es = locale === "es";
  const name = productName(product, locale);
  const money = new Intl.NumberFormat(es ? "es-US" : "en-US", { style: "currency", currency: "USD" });
  return <PublicSeoPage locale={locale}>
    <Link href={localeHref("/medialunas", locale)}>← {es ? "Ver la carta" : "Explore the menu"}</Link>
    <h1>{name}</h1>
    <div className="seo-public-detail">
      <SeoProductPhoto src={product.imageUrl} alt={`${name} · Not a Croissant NYC`} priority />
      <section aria-label={es ? "Información del producto" : "Product details"}>
        <p>{productDescription(product, locale)}</p>
        <h2>{es ? "Formatos y precios" : "Pack sizes and prices"}</h2>
        <ul className="seo-public-packs">{packOffers(product, locale).map(pack => <li key={`${pack.quantity}-${pack.cents}`}><span>{pack.name}</span><strong>{money.format(pack.cents / 100)}</strong></li>)}</ul>
        {halfNeedsMix(product) && <p>{t(locale, "shop.halfHint")}</p>}
        <p className="seo-public-note">{es ? "Los mínimos del pedido, las combinaciones permitidas, impuestos y gastos de entrega se muestran en la tienda antes de confirmar." : "Order minimums, permitted combinations, taxes and delivery charges are shown in the store before confirmation."}</p>
        {product.stock === 0 ? <p><strong>{es ? "Temporalmente agotado." : "Currently sold out."}</strong></p> : <Link href={productOrderHref(product.id, locale)} className="btn btn-primary" aria-label={es ? `Pedir ${name}` : `Order ${name}`}>{es ? "PEDIR" : "ORDER"}</Link>}
        <h2>{es ? "Cómo pedir" : "How to order"}</h2>
        <p>{es ? `Haz tu pedido con al menos ${MIN_LEAD_HOURS} horas de anticipación. La entrega depende de la zona, fecha y disponibilidad; confirmamos los pedidos de entrega antes de solicitar el pago.` : `Pre-order at least ${MIN_LEAD_HOURS} hours ahead. Delivery depends on your area, date and availability; delivery requests are confirmed before payment is requested.`}</p>
      </section>
    </div>
    <SeoJsonLd value={productJsonLd(product, locale)} />
    <SeoJsonLd value={{ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Not a Croissant", item: canonicalUrl("/", locale) },
      { "@type": "ListItem", position: 2, name: es ? "Carta" : "Menu", item: canonicalUrl("/medialunas", locale) },
      { "@type": "ListItem", position: 3, name, item: canonicalUrl(productPath(product), locale) },
    ] }} />
  </PublicSeoPage>;
}
