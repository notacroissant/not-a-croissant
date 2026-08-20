"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "./AuthContext";
import { resolveLocale, type Locale, type MessageKey } from "@/lib/i18n";
import { makeSiteText } from "@/lib/i18n/siteText";
import { useSiteTextOverrides } from "@/components/useSiteText";

const STORAGE_KEY = "nac_locale";

interface I18nValue {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: (key: MessageKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nValue | null>(null);

/**
 * Resolves the UI language from (in priority): the signed-in user's profile,
 * a persisted choice (localStorage + cookie), and the browser language.
 * Sits inside <AuthProvider> so it can read `profile.locale`, and reacts live
 * to profile changes (the profile is onSnapshot-subscribed in AuthContext).
 *
 * Client-only signals (localStorage/navigator) are read AFTER mount so the
 * first render matches the server (always DEFAULT), avoiding hydration errors;
 * English users see a one-frame switch, which is fine behind the app's spinner.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth();
  // Los textos que el obrador cambió desde el panel. Van aquí y no en cada
  // pantalla: todo lo que llama a `useI18n().t` los recibe sin tocar una línea.
  const overrides = useSiteTextOverrides();
  const [stored, setStored] = useState<string | null>(null);
  const [nav, setNav] = useState<string | null>(null);

  useEffect(() => {
    try {
      setStored(localStorage.getItem(STORAGE_KEY));
    } catch {
      /* ignore */
    }
    setNav(typeof navigator !== "undefined" ? navigator.language : null);
  }, []);

  const locale = resolveLocale({ profileLocale: profile?.locale, stored, navigator: nav });

  function setLocale(l: Locale) {
    try {
      localStorage.setItem(STORAGE_KEY, l);
    } catch {
      /* ignore */
    }
    // Mirror to a cookie so public server components (landing/legal) can read it.
    try {
      document.cookie = `${STORAGE_KEY}=${l}; path=/; max-age=31536000; samesite=lax`;
    } catch {
      /* ignore */
    }
    setStored(l);
  }

  const value = useMemo<I18nValue>(() => {
    const text = makeSiteText(locale, overrides);
    return { locale, setLocale, t: text.t };
  }, [locale, overrides]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used within <I18nProvider>");
  return ctx;
}
