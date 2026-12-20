import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import "./globals.css";
import "./brand.css";
import CookieBanner from "@/components/CookieBanner";
import OptionalAnalytics from "@/components/OptionalAnalytics";
import OptionalGoogleAnalytics from "@/components/OptionalGoogleAnalytics";
import { AuthProvider } from "@/context/AuthContext";
import { I18nProvider } from "@/context/I18nContext";
import { CartProvider } from "@/context/CartContext";
import { CancelEmptyCartReminder } from "@/components/portal/CartReminder";
import FunnelTracker from "@/components/FunnelTracker";
import SeoJsonLd from "@/components/SeoJsonLd";
import { getServerLocale } from "@/lib/i18n/server";
import { getSiteMedia } from "@/lib/firebase/siteMediaServer";
import { getPublicCatalog } from "@/lib/publicCatalogServer";
import { isSeoPage, seoMetadata, SEO_ORIGIN } from "@/lib/seo";

// Pinned font packages keep the same typefaces without a build-time Google CSS
// request (extensionless font URLs can break Turbopack's query parser).
const archivo = localFont({ src: "../../node_modules/@fontsource-variable/archivo/files/archivo-latin-wght-normal.woff2", weight: "400 700", variable: "--font-sans", display: "swap" });
const archivoBlack = localFont({ src: "../../node_modules/@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff2", weight: "400", variable: "--font-display", display: "swap" });
const instrumentSerif = localFont({ src: [
  { path: "../../node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-normal.woff2", weight: "400", style: "normal" },
  { path: "../../node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2", weight: "400", style: "italic" },
], variable: "--font-serif", display: "swap" });

export async function generateMetadata(): Promise<Metadata> {
  const [locale, requestHeaders] = await Promise.all([getServerLocale(), headers()]);
  const path = requestHeaders.get("x-nac-seo-path") || "";
  const es = locale === "es";
  const common: Metadata = {
    ...(path === "/" && { verification: { google: "iGNVW6cd2apq_jT41F5vmM9WbXYkv1ZCqIxvJCUKa1k" } }),
    metadataBase: new URL(SEO_ORIGIN), manifest: "/manifest.webmanifest",
    appleWebApp: { capable: true, title: "Not a Croissant", statusBarStyle: "default" },
    // Keep file-based icon.png/apple-icon.png; do not override with icons.apple.
    title: "Not a Croissant", robots: { index: false, follow: false },
  };
  if (!isSeoPage(path)) return common;
  const media = await getSiteMedia();
  const title = path === "/app"
    ? es ? "Pide medialunas en Nueva York | Not a Croissant" : "Order Medialunas in NYC | Not a Croissant"
    : es ? "Medialunas argentinas en Nueva York | Not a Croissant" : "Argentine Medialunas in NYC | Not a Croissant";
  const description = path === "/app"
    ? es ? "Elige tus sabores y cantidades, consulta precios y reserva tu fecha. Retiro en East Harlem o reparto de fin de semana en zonas de Nueva York."
      : "Choose flavors and pack sizes, check prices and reserve a date. Pick up in East Harlem or request weekend delivery in select NYC neighborhoods."
    : es
    ? "Medialunas argentinas artesanales en Nueva York. Pide clásicas y rellenas para retirar en East Harlem, Manhattan, o para entrega local."
    : "Handmade Argentine medialunas in NYC. Preorder classic and filled medialunas for pickup in East Harlem, Manhattan, or local delivery.";
  return { ...common, ...seoMetadata(path, locale, title, description, media.heroUrl) };
}
export const viewport: Viewport = { themeColor: "#490000" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [locale, requestHeaders] = await Promise.all([getServerLocale(), headers()]);
  const path = requestHeaders.get("x-nac-seo-path") || "";
  const catalog = path === "/app" ? await getPublicCatalog() : null;
  return (
    <html lang={locale} className={`${archivo.variable} ${archivoBlack.variable} ${instrumentSerif.variable}`}>
      <body>
        <script dangerouslySetInnerHTML={{ __html: "window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__nacInstall=e;});" }} />
        {isSeoPage(path) && <SeoJsonLd value={{ "@context": "https://schema.org", "@graph": [
          { "@type": "Organization", "@id": `${SEO_ORIGIN}/#organization`, name: "Not a Croissant", url: SEO_ORIGIN, logo: `${SEO_ORIGIN}/icon-512.png`, sameAs: ["https://www.instagram.com/notacroissantnyc/"] },
          { "@type": "WebSite", "@id": `${SEO_ORIGIN}/#website`, name: "Not a Croissant", url: SEO_ORIGIN, inLanguage: ["en", "es"], publisher: { "@id": `${SEO_ORIGIN}/#organization` } },
        ] }} />}
        <AuthProvider>
          <I18nProvider initialLocale={locale}>
            <CartProvider initialCatalog={path === "/app" ? catalog?.products ?? [] : undefined} initialPreparations={catalog?.preparations}>
              <CancelEmptyCartReminder />
              {children}<FunnelTracker /><OptionalAnalytics /><OptionalGoogleAnalytics /><CookieBanner />
            </CartProvider>
          </I18nProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
