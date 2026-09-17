"use client";

import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { useI18n } from "@/context/I18nContext";
import Icon from "./Icon";

/** The same brand bar across customer screens; actions remain page-specific. */
export default function AppHeader({ right, center, border = true, tone = "default" }: { right?: ReactNode; center?: ReactNode; border?: boolean; tone?: "default" | "brand" }) {
  const { t } = useI18n();
  return (
    <header className={`app-header${tone === "brand" ? " shop-brand-header" : ""}`} style={border ? undefined : { borderBottom: "none" }}>
      <div className="app-header-brand">
        <Link href="/app" aria-label={`Not a Croissant · ${t("nav.store")}`} className="app-header-logo">
          <Image src={tone === "brand" ? "/logo-wordmark-cream.png" : "/logo-wordmark.png"} alt="Not a Croissant" width={176} height={59} priority />
        </Link>
        <Link className="app-header-site" href="/"><Icon name="arrowLeft" size={14} />{t("nav.site")}</Link>
      </div>
      {center}
      {right}
    </header>
  );
}
