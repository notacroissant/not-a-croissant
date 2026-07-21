import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AuthProvider } from "@/context/AuthContext";
import { CartProvider } from "@/context/CartContext";
import { siteBaseUrl } from "@/lib/site";

export const metadata: Metadata = {
  title: "Not a Croissant™ — Medialunas, made in New York",
  description:
    "Our own medialuna, made in New York. 72 hours. By hand. No shortcuts. Pre-order fresh & frozen clásicas and rellenas.",
  metadataBase: new URL(siteBaseUrl()),
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Not a Croissant", statusBarStyle: "default" },
  icons: { apple: "/logo.png" },
  openGraph: {
    title: "Not a Croissant™",
    description: "Medialunas, made in New York. 72 hours. By hand. No shortcuts.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#3b0a0a",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link
          href="https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700&family=Archivo+Black&family=Instrument+Serif:ital@0;1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <AuthProvider>
          <CartProvider>{children}</CartProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
