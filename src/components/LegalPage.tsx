import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { t, type Locale } from "@/lib/i18n";

export function LH({ children }: { children: ReactNode }) {
  return <h2 style={{ fontSize: 20, fontWeight: 700, margin: "28px 0 10px" }}>{children}</h2>;
}

export function LP({ children }: { children: ReactNode }) {
  return <p style={{ fontSize: 15, lineHeight: 1.7, color: "rgb(var(--ink-rgb) / .85)", margin: "0 0 12px" }}>{children}</p>;
}

export default function LegalPage({
  locale,
  title,
  updated,
  children,
}: {
  locale: Locale;
  title: string;
  updated: string;
  children: ReactNode;
}) {
  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "36px clamp(20px,5vw,40px) 80px" }}>
      <Link href="/" style={{ fontSize: 13.5, color: "var(--terracotta)", fontWeight: 700, padding: "10px 4px", margin: "-10px -4px" }}>{t(locale, "legal.back")}</Link>
      {/* The trimmed wordmark — logo.png is a mostly-empty square. */}
      <Image src="/logo-wordmark.png" alt="Not a Croissant" width={101} height={34} style={{ display: "block", margin: "22px 0 14px" }} />
      <h1 className="display" style={{ fontSize: "clamp(32px,6vw,46px)", lineHeight: 1.05, margin: 0 }}>{title}</h1>
      <div style={{ fontSize: 12.5, color: "var(--text-faint)", margin: "8px 0 20px" }}>{t(locale, "legal.updatedLabel")} {updated}</div>
      {children}
      <p style={{ fontSize: 12.5, color: "var(--text-faint)", lineHeight: 1.6, marginTop: 32, borderTop: "1px solid rgb(var(--ink-rgb) / .15)", paddingTop: 16 }}>
        {t(locale, "legal.disclaimer")}
      </p>
    </main>
  );
}
