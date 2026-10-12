"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "./AuthContext";
import { normalizeLocale, resolveLocale, type Locale, type MessageKey } from "@/lib/i18n";
import { makeSiteText } from "@/lib/i18n/siteText";
import { useSiteTextOverrides } from "@/components/useSiteText";
import { isSeoPage, localeHref } from "@/lib/seo";

const STORAGE_KEY = "nac_locale";
function persistLocale(locale: Locale) {
  try { localStorage.setItem(STORAGE_KEY, locale); } catch { /* unavailable */ }
  try { document.cookie = `${STORAGE_KEY}=${locale}; path=/; max-age=31536000; samesite=lax`; } catch { /* unavailable */ }
}
function readLocale(): Locale | null {
  try {
    if (isSeoPage(window.location.pathname)) {
      const explicit = normalizeLocale(new URL(window.location.href).searchParams.get("lang"));
      if (explicit) return explicit;
    }
  } catch { /* unavailable */ }
  let cookie: Locale | null = null;
  let stored: Locale | null = null;
  try { cookie = normalizeLocale(document.cookie.match(/(?:^|;\s*)nac_locale=([^;]*)/)?.[1]); } catch { /* unavailable */ }
  try { stored = normalizeLocale(localStorage.getItem(STORAGE_KEY)); } catch { /* unavailable */ }
  return cookie ?? stored;
}
interface I18nValue { locale: Locale; setLocale: (l: Locale) => void; t: (key: MessageKey, vars?: Record<string, string | number>) => string }
const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children, initialLocale }: { children: ReactNode; initialLocale?: Locale }) {
  const { profile } = useAuth();
  const router = useRouter();
  const overrides = useSiteTextOverrides();
  const [stored, setStored] = useState<string | null>(initialLocale ?? null);
  const [nav, setNav] = useState<string | null>(null);
  useEffect(() => {
    const choice = readLocale();
    if (choice) { setStored(choice); persistLocale(choice); }
    setNav(typeof navigator !== "undefined" ? navigator.language : null);
    function syncChoice(event: StorageEvent) {
      if (event.key !== STORAGE_KEY) return;
      const choice = readLocale();
      setStored(choice);
      router.refresh();
    }
    window.addEventListener("storage", syncChoice);
    return () => window.removeEventListener("storage", syncChoice);
  }, [router]);
  useEffect(() => {
    if (initialLocale) setStored(initialLocale);
  }, [initialLocale]);
  const locale = resolveLocale({ profileLocale: profile?.locale, stored, navigator: nav });
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const setLocale = useCallback((l: Locale) => {
    persistLocale(l);
    setStored(l);
    if (isSeoPage(window.location.pathname)) {
      router.push(localeHref(`${window.location.pathname}${window.location.search}${window.location.hash}`, l), { scroll: false });
      // English without a lang parameter still needs the changed cookie on the server.
      router.refresh();
    } else router.refresh();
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
