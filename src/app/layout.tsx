import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import localFont from "next/font/local";
import "./globals.css";
import "./brand.css";
import "./thanksgiving-preview.css";
import { ThanksgivingVisualPreview } from "@/components/ThanksgivingVisualPreview";
import CookieBanner from "@/components/CookieBanner";
import OptionalAnalytics from "@/components/OptionalAnalytics";
import { AuthProvider } from "@/context/AuthContext";
import { I18nProvider } from "@/context/I18nContext";
import { CartProvider } from "@/context/CartContext";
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
  const description = es
    ? "Medialunas artesanales hechas en Nueva York. Consulta las clásicas y rellenas y haz tu pedido para recogida o entrega sujeta a disponibilidad."
    : "Handmade Argentine medialunas in New York City. Explore classic and filled medialunas and pre-order for pickup or delivery, subject to availability.";
  return { ...common, ...seoMetadata(path, locale, title, description, media.heroUrl) };
}
export const viewport: Viewport = { themeColor: "#490000" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [locale, requestHeaders] = await Promise.all([getServerLocale(), headers()]);
  const path = requestHeaders.get("x-nac-seo-path") || "";
  const catalog = path === "/app" ? await getPublicCatalog() : null;
  const thanksgivingPreview = process.env.VERCEL_ENV === "preview" && process.env.VERCEL_GIT_COMMIT_REF === "preview/thanksgiving-theme-20261105";
  const previewMedia = thanksgivingPreview ? await getSiteMedia() : null;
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
              <ThanksgivingVisualPreview enabled={thanksgivingPreview} imageUrl={previewMedia?.heroUrl || ""}>{children}</ThanksgivingVisualPreview><FunnelTracker /><OptionalAnalytics /><CookieBanner />
            </CartProvider>
          </I18nProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
