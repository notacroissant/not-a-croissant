"use client";

import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { useI18n } from "@/context/I18nContext";

/**
 * Slim, consistent brand bar for the portal: logo (→ shop) on the left, a way
 * back out to the public site next to it, and an optional action slot on the
 * right. The "back to site" link matters because the portal is a closed shell:
 * without it there is no route from the shop back to notacroissant.com.
 */
export default function AppHeader({ right, center, border = true, tone = "default" }: { right?: ReactNode; center?: ReactNode; border?: boolean; tone?: "default" | "brand" }) {
  const { t } = useI18n();
  return (
    <header className={`app-header${tone === "brand" ? " shop-brand-header" : ""}`}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        padding: "10px 20px",
        borderBottom: border ? "1px solid var(--line)" : "none",
        background: "var(--cream)",
        flex: "none",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
        {/* logo-wordmark.png is logo.png trimmed of its transparent padding (the
            square original wastes ~80% of its height, which is why the mark used
            to render tiny). Natural ratio ≈ 2.98:1. */}
        <Link href="/app" aria-label="Not a Croissant · Tienda" style={{ display: "flex", alignItems: "center", flex: "none" }}>
          <Image src={tone === "brand" ? "/logo-wordmark-cream.png" : "/logo-wordmark.png"} alt="Not a Croissant" width={tone === "brand" ? 176 : 101} height={tone === "brand" ? 59 : 34} priority style={{ display: "block" }} />
        </Link>
        <Link
          className="app-header-site"
          href="/"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            fontSize: 11.5,
            fontWeight: 700,
            color: "var(--text-faint)",
            border: "1px solid var(--line)",
            borderRadius: 999,
            padding: "8px 12px",
            whiteSpace: "nowrap",
            flex: "none",
          }}
        >
          ← {t("nav.site")}
        </Link>
      </div>
      {center}
      {right}
    </header>
  );
}
