import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { t, type Locale } from "@/lib/i18n";
import Icon from "@/components/ui/Icon";

export function LH({ children }: { children: ReactNode }) {
  return <h2 style={{ fontSize: 20, fontWeight: 700, margin: "28px 0 10px" }}>{children}</h2>;
}
export function LP({ children }: { children: ReactNode }) {
  return <p style={{ fontSize: 15, lineHeight: 1.7, color: "var(--text-muted)", margin: "0 0 12px" }}>{children}</p>;
}
export default function LegalPage({ locale, title, updated, children }: { locale: Locale; title: string; updated: string; children: ReactNode }) {
  return <div className="legal-page">
    <header className="legal-header">
      <Link href="/" aria-label="Not a Croissant"><Image src="/logo-wordmark-cream.png" alt="Not a Croissant" width={144} height={48} /></Link>
      <Link href="/"><Icon name="arrowLeft" size={15} />{t(locale, "legal.back").replace(/^←\s*/, "")}</Link>
    </header>
    <main className="legal-content">
      <h1 className="display">{title}</h1>
      <div style={{ fontSize: 13, color: "var(--text-faint)", margin: "12px 0 32px" }}>{t(locale, "legal.updatedLabel")} {updated}</div>
      {children}
      <p style={{ fontSize: 13, color: "var(--text-faint)", lineHeight: 1.6, marginTop: 32, borderTop: "1px solid var(--line)", paddingTop: 20 }}>{t(locale, "legal.disclaimer")}</p>
    </main>
  </div>;
}
