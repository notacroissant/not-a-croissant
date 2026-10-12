import type { Metadata, Viewport } from "next";
import { Archivo, Archivo_Black, Instrument_Serif } from "next/font/google";
import "./globals.css";
import "./brand.css";
import CookieBanner from "@/components/CookieBanner";
import OptionalAnalytics from "@/components/OptionalAnalytics";
import { AuthProvider } from "@/context/AuthContext";
import { I18nProvider } from "@/context/I18nContext";
import { CartProvider } from "@/context/CartContext";
import FunnelTracker from "@/components/FunnelTracker";
import { siteBaseUrl } from "@/lib/site";

// Self-hosted via next/font: no render-blocking request to Google Fonts, no layout shift.
const archivo = Archivo({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});
const archivoBlack = Archivo_Black({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-display",
  display: "swap",
});
const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Not a Croissant™ — Medialunas, made in New York",
  description:
    "Our own medialuna, made in New York. 72 hours. By hand. No shortcuts. Pre-order fresh & frozen clásicas and rellenas.",
  metadataBase: new URL(siteBaseUrl()),
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Not a Croissant", statusBarStyle: "default" },
  // No `icons` field on purpose. The tab icon and the iOS one come from
  // src/app/icon.png and src/app/apple-icon.png (App Router file conventions),
  // and declaring `icons` here OVERRIDES those — which is why this site shipped
  // with no tab icon at all: it declared only `icons.apple`, and that one line
  // suppressed the rest. Both files are built by `npm run icons`.
  openGraph: {
    title: "Not a Croissant™",
    description: "Medialunas, made in New York. 72 hours. By hand. No shortcuts.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#490000",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${archivo.variable} ${archivoBlack.variable} ${instrumentSerif.variable}`}>
      <body>
        {/*
          CHROME AVISA UNA SOLA VEZ, Y NO ESPERA A REACT.
          El evento `beforeinstallprompt` puede dispararse antes de que la
          página termine de hidratarse. Si en ese momento no hay nadie
          escuchando, se pierde para siempre y el aviso de "ponla en tu
          teléfono" no aparece nunca en Android — sin error y sin forma de
          notarlo. Este script se ejecuta antes que todo lo demás, lo guarda, y
          el componente lo recoge cuando arranca (ver InstalarApp.tsx).
        */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              "window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__nacInstall=e;});",
          }}
        />
        <AuthProvider>
          <I18nProvider>
            <CartProvider>{children}<FunnelTracker /><OptionalAnalytics /><CookieBanner /></CartProvider>
          </I18nProvider>
        </AuthProvider>
      </body>
    </html>
  );
}

