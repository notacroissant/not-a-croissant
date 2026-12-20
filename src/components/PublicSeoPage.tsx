import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import type { Locale } from "@/lib/i18n";
import { localeHref } from "@/lib/seo";
import LangToggle from "@/components/LangToggle";
import { PrivacyButton } from "@/components/FunnelPrivacy";
import "./PublicSeoPage.css";

export default function PublicSeoPage({ locale, children, orderHref }: { orderHref?: string; locale: Locale; children: ReactNode }) {
  const es = locale === "es";
  return <div className="seo-public">
    <header className="seo-public-header">
      <Link href={localeHref("/", locale)} aria-label="Not a Croissant"><Image src="/logo-wordmark-cream.svg" unoptimized alt="Not a Croissant" width={150} height={50} /></Link>
      <nav aria-label={es ? "Navegación" : "Navigation"}>
        <Link href={localeHref("/medialunas", locale)}>Medialunas</Link>
        <Link href={localeHref("/catering", locale)}>{es ? "Cafés y eventos" : "Cafés & events"}</Link>
        <LangToggle locale={locale} />
        <Link href={orderHref ?? localeHref("/app", locale)} className="btn btn-cream">{es ? "PEDIR" : "ORDER"}</Link>
      </nav>
    </header>
    <main className="seo-public-main">{children}</main>
    <footer className="seo-public-footer">
      <span>NOT A CROISSANT™ · NEW YORK</span>
      <Link href={localeHref("/", locale)}>{es ? "Nuestra historia" : "Our story"}</Link>
      <Link href={localeHref("/terms", locale)}>{es ? "Condiciones" : "Terms"}</Link>
      <Link href={localeHref("/privacy", locale)}>{es ? "Privacidad" : "Privacy"}</Link>
      <PrivacyButton en={!es} footer />
      <Link href={localeHref("/refunds", locale)}>{es ? "Reembolsos" : "Refunds"}</Link>
    </footer>
  </div>;
}
