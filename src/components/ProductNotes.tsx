import Link from "next/link";
import { halfHintKey } from "@/lib/catalog";
import type { Product } from "@/lib/types";
import { t, type Locale } from "@/lib/i18n";
import { localeHref } from "@/lib/seo";

export function HalfHint({ product, locale, className }: { product: Product; locale: Locale; className?: string }) {
  const key = halfHintKey(product);
  return key ? <p className={className}>{t(locale, key)}</p> : null;
}

export function BakingGuide({ locale, showTime = true }: { locale: Locale; showTime?: boolean }) {
  return <p style={{ marginBlock: 10, fontSize: 14, lineHeight: 1.5 }}>
    {showTime && (locale === "es" ? "Calcula unas 5–6 horas de levado antes de hornear. " : "Allow about 5–6 hours for proofing before baking. ")}
    <Link href={localeHref("/bake-at-home", locale)} style={{ color: "inherit", fontWeight: 700, textDecoration: "underline" }}>
      {locale === "es" ? "Guía de horneado" : "Baking guide"} →
    </Link>
  </p>;
}
