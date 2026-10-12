"use client";
import { usePathname } from "next/navigation";
import type { Locale } from "@/lib/i18n";
import { useI18n } from "@/context/I18nContext";
import { isSeoPage, localeHref } from "@/lib/seo";

export default function LangToggle({ locale }: { locale: Locale }) {
  const { setLocale } = useI18n();
  const pathname = usePathname();
  return <div className="language-toggle" role="group" aria-label={locale === "es" ? "Idioma" : "Language"}>
    {(["es", "en"] as Locale[]).map(l => isSeoPage(pathname) ? <a
      key={l} href={localeHref(pathname, l)} hrefLang={l} lang={l}
      aria-current={locale === l ? "page" : undefined}
      onClick={event => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault(); setLocale(l);
      }}
      style={{ color: "inherit", display: "inline-block", padding: "6px 10px", textDecoration: "none", fontWeight: locale === l ? 700 : 400, opacity: locale === l ? 1 : .65 }}
    >{l.toUpperCase()}</a> : <button key={l} type="button" onClick={() => setLocale(l)} aria-pressed={locale === l}>{l.toUpperCase()}</button>)}
  </div>;
}
