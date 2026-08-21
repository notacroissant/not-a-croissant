"use client";

import { useRouter } from "next/navigation";
import type { Locale } from "@/lib/i18n";

/**
 * ES/EN language switch for public server-rendered pages (landing, legal).
 * Persists to the `nac_locale` cookie (which server components read) + localStorage
 * (which the in-app client i18n reads), then refreshes so the server re-renders.
 */
export default function LangToggle({ locale }: { locale: Locale }) {
  const router = useRouter();

  function set(l: Locale) {
    if (l === locale) return;
    try {
      document.cookie = `nac_locale=${l}; path=/; max-age=31536000; samesite=lax`;
      localStorage.setItem("nac_locale", l);
    } catch {
      /* ignore */
    }
    router.refresh();
  }

  return (
    <div style={{ display: "inline-flex", gap: 2, border: "1px solid rgb(var(--ink-rgb) / .2)", borderRadius: 999, padding: 2 }}>
      {(["es", "en"] as Locale[]).map((l) => (
        <button
          key={l}
          onClick={() => set(l)}
          aria-pressed={locale === l}
          style={{
            border: 0,
            cursor: "pointer",
            borderRadius: 999,
            // 20px de alto era menos de lo que cubre un dedo, y este control
            // decide en qué idioma se lee la página entera.
            padding: "7px 12px",
            fontSize: 12,
            fontWeight: 700,
            background: locale === l ? "var(--ink, #1c1816)" : "transparent",
            color: locale === l ? "#f6efe4" : "var(--text-faint)",
          }}
        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
