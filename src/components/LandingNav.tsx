"use client";

import { useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import Icon from "@/components/ui/Icon";
import LangToggle from "./LangToggle";
import { ScrollSpy } from "./ui/Reveal";
import { bindText, type SiteTextData } from "@/lib/i18n/siteText";
import { localeHref } from "@/lib/seo";
import "./LandingNav.css";

export default function LandingNav({ text }: { text: SiteTextData }) {
  const { t } = bindText(text);
  const es = text.locale === "es";
  const menu = useRef<HTMLDetailsElement>(null);
  const links = [
    { href: "#order", label: t("landing.nav.order") },
    { href: localeHref("/medialunas", text.locale), label: "Medialunas" },
    { href: localeHref("/catering", text.locale), label: es ? "Cafés y eventos" : "Cafés & events" },
    { href: "#how", label: t("landing.hero.howItWorks") },
    { href: "#story", label: t("landing.nav.story") },
    { href: "#process", label: t("landing.nav.process") },
    { href: "#faq", label: t("landing.nav.faq") },
  ];
  return <>
    <a className="landing-skip" href="#hero">{es ? "Saltar al contenido" : "Skip to content"}</a>
    <nav className="landing-nav" aria-label={es ? "Navegación principal" : "Main navigation"}>
      <a href="#hero" className="nav-logo"><Image src="/logo-wordmark-cream.svg" unoptimized alt="Not a Croissant™" width={125} height={42} priority style={{ display: "block", height: "100%", width: "auto" }} /></a>
      <div className="landing-desktop-links">{links.filter(l => l.href !== "#how" && l.href !== "#process").map(l => <a className="nav-link" key={l.href} href={l.href}>{l.label}</a>)}</div>
      <div className="landing-actions">
        <div className="landing-desktop-language"><LangToggle locale={text.locale} /></div>
        <Link href={localeHref("/app", text.locale)} className="btn btn-cream landing-nav-order">{es ? "PEDIR" : "ORDER"}</Link>
        <details ref={menu} className="landing-menu" onKeyDown={e => {
          if (e.key === "Escape" && menu.current?.open) { menu.current.open = false; menu.current.querySelector("summary")?.focus(); }
        }}>
          <summary aria-label={es ? "Menú de navegación" : "Navigation menu"}><Icon name="menu" size={21} /></summary>
          <div className="landing-menu-panel" onClick={e => { if ((e.target as HTMLElement).closest("a") && menu.current) menu.current.open = false; }}>
            {links.map(l => <a key={l.href} href={l.href}>{l.label}</a>)}
            <Link href="/app/orders" className="landing-orders-link">{es ? "Mis pedidos" : "My orders"} →</Link>
            <div className="landing-menu-language"><span>{es ? "Idioma" : "Language"}</span><LangToggle locale={text.locale} /></div>
          </div>
        </details>
      </div>
    </nav>
    <ScrollSpy />
  </>;
}
