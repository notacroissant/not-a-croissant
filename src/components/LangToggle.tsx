"use client";

import type { Locale } from "@/lib/i18n";
import { useI18n } from "@/context/I18nContext";

/**
 * ES/EN language switch for public server-rendered pages (landing, legal).
 * Uses the same preference as the shop, then refreshes the server-rendered text.
 */
export default function LangToggle({ locale }: { locale: Locale }) {
  const { setLocale } = useI18n();

  function set(l: Locale) {
    // Even the already-visible choice is explicit: a profile default can
    // differ from the server page while authentication is still resolving.
    setLocale(l);
  }

  return (
    <div className="language-toggle" role="group" aria-label={locale === "es" ? "Idioma" : "Language"}>
      {(["es", "en"] as Locale[]).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => set(l)}
          aria-pressed={locale === l}

        >
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
