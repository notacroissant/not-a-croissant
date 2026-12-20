import Link from "next/link";
import PublicSeoPage from "@/components/PublicSeoPage";
import CateringInquiry from "@/components/CateringInquiry";
import { getSiteMedia } from "@/lib/firebase/siteMediaServer";
import { getActiveCatalog } from "@/lib/firebase/catalogServer";
import { productName } from "@/lib/catalog";
import { siteTextData } from "@/lib/i18n/textsServer";
import { getServerLocale } from "@/lib/i18n/server";
import { localeHref, seoMetadata } from "@/lib/seo";
export async function generateMetadata() {
  const [locale, media] = await Promise.all([getServerLocale(), getSiteMedia()]);
  return seoMetadata("/catering", locale,
    locale === "es" ? "Medialunas para cafeterías y eventos en Nueva York | Not a Croissant" : "Wholesale Medialunas for Cafés & Events in NYC | Not a Croissant",
    locale === "es" ? "Solicita una cotización mayorista de medialunas argentinas congeladas u horneadas para tu cafetería en Nueva York o consulta por eventos." : "Request a wholesale quote for frozen or baked Argentine medialunas for your New York café, or ask about a special event.", media.heroUrl);
}
export default async function CateringPage() {
  const locale = await getServerLocale();
  const [text, products] = await Promise.all([siteTextData(locale), getActiveCatalog()]);
  const es = locale === "es";
  return <PublicSeoPage locale={locale}>
    <span className="brand-eyebrow">NOT A CROISSANT · NYC</span>
    <h1>{es ? "Medialunas para cafeterías y eventos" : "Medialunas for cafés & events"}</h1>
    <CateringInquiry text={text} menu={products.map(p => productName(p, locale))} />
    <p><Link href={localeHref("/medialunas", locale)}>{es ? "Explorar la carta" : "Explore the menu"} →</Link></p>
  </PublicSeoPage>;
}
