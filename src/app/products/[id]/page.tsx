import Link from "next/link";
import { getPublicDelivery } from "@/lib/firebase/siteMediaServer";
import { serviceSummary } from "@/lib/storefrontIdentity";
import { notFound } from "next/navigation";
import { getServerLocale } from "@/lib/i18n/server";
import { getPublicCatalog } from "@/lib/publicCatalogServer";
import { canonicalUrl, localeHref, packOffers, productDescription, productJsonLd, productPath, seoMetadata } from "@/lib/seo";
import { productOrderHref } from "@/lib/productSelection";
import { MIN_LEAD_HOURS, productName } from "@/lib/catalog";
import { HalfHint, BakingGuide } from "@/components/ProductNotes";
import PublicSeoPage from "@/components/PublicSeoPage";
import SeoProductPhoto from "@/components/SeoProductPhoto";
import SeoJsonLd from "@/components/SeoJsonLd";
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: Props) {
  const [{ id }, locale, catalog] = await Promise.all([params, getServerLocale(), getPublicCatalog()]);
  const product = catalog?.products.find(p => p.id === id);
  if (!product) return { title: "Not a Croissant", robots: { index: false, follow: false } };
  const name = productName(product, locale);
  const title = locale === "es"
    ? `Medialunas ${name.toLocaleLowerCase("es").replace(/^rellenas /, "rellenas de ")} en Nueva York`
    : `${name === "Frozen classics" ? "Frozen classic" : name} medialunas in NYC`;
  return seoMetadata(productPath(product), locale, `${title} | NOT`, productDescription(product, locale), product.imageUrl);
}
export default async function ProductPage({ params }: Props) {
  const [{ id }, locale, catalog] = await Promise.all([params, getServerLocale(), getPublicCatalog()]);
  if (!catalog) throw new Error("Public catalog temporarily unavailable");
  const product = catalog.products.find(p => p.id === id);
  if (!product) notFound();
  const es = locale === "es";
  const schedule = await getPublicDelivery();
  const name = productName(product, locale);
  const money = new Intl.NumberFormat(es ? "es-US" : "en-US", { style: "currency", currency: "USD" });
  return <PublicSeoPage locale={locale} orderHref={product.stock === 0 ? undefined : productOrderHref(product.id, locale)}>
    <Link href={localeHref("/medialunas", locale)}>← {es ? "Ver la carta" : "Explore the menu"}</Link>
    <h1>{name}</h1>
    <div className="seo-public-detail">
      <SeoProductPhoto frozen={product.id === "cz"} src={product.imageUrl} alt={`${name} · Not a Croissant NYC`} priority />
      <section aria-label={es ? "Información del producto" : "Product details"}>
        <p>{productDescription(product, locale)}</p>
        <h2>{es ? "Precios al público" : "Retail prices"}</h2>
        <ul className="seo-public-packs">{packOffers(product, locale).map(pack => <li key={`${pack.quantity}-${pack.cents}`}><span>{pack.name}</span><strong>{money.format(pack.cents / 100)}</strong></li>)}</ul>
        <HalfHint product={product} locale={locale} />
        {product.id === "cz" && <BakingGuide locale={locale} showTime={false} />}
        <p className="seo-public-note">{es ? "Los mínimos del pedido, las combinaciones permitidas, impuestos y gastos de entrega se muestran en la tienda antes de confirmar." : "Order minimums, permitted combinations, taxes and delivery charges are shown in the store before confirmation."}</p>
        {product.stock === 0 ? <p><strong>{es ? "Temporalmente agotado." : "Currently sold out."}</strong></p> : <Link href={productOrderHref(product.id, locale)} className="btn btn-primary" aria-label={es ? `Pedir ${name}` : `Order ${name}`}>{es ? "PEDIR" : "ORDER"}</Link>}
        <h2>{es ? "Cómo pedir" : "How to order"}</h2>
        <p>{serviceSummary(locale, schedule)} {es ? `Pide con al menos ${MIN_LEAD_HOURS} horas de anticipación. Comprueba la disponibilidad en la tienda. Te enviaremos el enlace de pago al confirmar el reparto.` : `Preorder at least ${MIN_LEAD_HOURS} hours ahead. Check availability in the shop. We send a payment link once delivery is confirmed.`}</p>
        <p>{es ? "¿Compras para una cafetería? " : "Buying for a café? "}<Link href={localeHref("/catering", locale)}>{es ? "Solicita una cotización mayorista" : "Request a wholesale quote"} →</Link></p>
      </section>
    </div>
    <SeoJsonLd value={{ ...productJsonLd(product, locale), name }} />
    <SeoJsonLd value={{ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
      { "@type": "ListItem", position: 1, name: "Not a Croissant", item: canonicalUrl("/", locale) },
      { "@type": "ListItem", position: 2, name: es ? "Carta" : "Menu", item: canonicalUrl("/medialunas", locale) },
      { "@type": "ListItem", position: 3, name, item: canonicalUrl(productPath(product), locale) },
    ] }} />
  </PublicSeoPage>;
}
