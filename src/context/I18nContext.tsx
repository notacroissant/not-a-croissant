"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "./AuthContext";
import { normalizeLocale, resolveLocale, type Locale, type MessageKey } from "@/lib/i18n";
import { makeSiteText } from "@/lib/i18n/siteText";
import { useSiteTextOverrides } from "@/components/useSiteText";

const STORAGE_KEY = "nac_locale";

function persistLocale(locale: Locale) {
  // Keep these independent: blocked localStorage must not prevent the cookie.
  try { localStorage.setItem(STORAGE_KEY, locale); } catch { /* unavailable */ }
  try { document.cookie = `${STORAGE_KEY}=${locale}; path=/; max-age=31536000; samesite=lax`; } catch { /* unavailable */ }
}

function readLocale(): Locale | null {
  let cookie: Locale | null = null;
  let stored: Locale | null = null;
  try { cookie = normalizeLocale(document.cookie.match(/(?:^|;\s*)nac_locale=([^;]*)/)?.[1]); } catch { /* unavailable */ }
  try { stored = normalizeLocale(localStorage.getItem(STORAGE_KEY)); } catch { /* unavailable */ }
  // Public server pages already use the cookie. Repair an older, conflicting
  // localStorage value instead of changing language when entering the shop.
  return cookie ?? stored;
}

interface I18nValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

/**
 * A device's persisted choice wins over the account default and browser.
 * A late profile snapshot must not undo a choice made on the landing page or
 * in the shop. Reading the profile never changes it; account preferences are
 * still saved explicitly from the account page.
 *
 * Client-only signals (localStorage/navigator) are read AFTER mount so the
 * first render matches the server (always DEFAULT), avoiding hydration errors;
 * English users see a one-frame switch, which is fine behind the app's spinner.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  const router = useRouter();
  // Los textos que el obrador cambió desde el panel. Van aquí y no en cada
  // pantalla: todo lo que llama a `useI18n().t` los recibe sin tocar una línea.
  const overrides = useSiteTextOverrides();
  const [stored, setStored] = useState<string | null>(null);
  const [nav, setNav] = useState<string | null>(null);

  useEffect(() => {
    const choice = readLocale();
    setStored(choice);
    if (choice) persistLocale(choice);
    setNav(typeof navigator !== "undefined" ? navigator.language : null);

    function syncChoice(event: StorageEvent) {
      if (event.key !== STORAGE_KEY) return;
      const choice = normalizeLocale(event.newValue);
      if (choice) {
        setStored(choice);
        router.refresh();
      }
    }
    window.addEventListener("storage", syncChoice);
    return () => window.removeEventListener("storage", syncChoice);
  }, [router]);

  const locale = resolveLocale({ profileLocale: profile?.locale, stored, navigator: nav });

  const setLocale = useCallback((l: Locale) => {
    persistLocale(l);
    setStored(l);
    // Refresh from either selector so cached public/server pages also use the
    // new cookie when the customer returns from the portal. Client state stays.
    router.refresh();
  }, [router]);

  const value = useMemo<I18nValue>(() => {
    const text = makeSiteText(locale, overrides);
    return { locale, setLocale, t: text.t };
  }, [locale, overrides, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within <I18nProvider>");
  return ctx;
}
