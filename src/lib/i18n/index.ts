import { es } from "./messages/es";
import { en } from "./messages/en";

export type Locale = "es" | "en";
export const LOCALES: Locale[] = ["es", "en"];
export const DEFAULT_LOCALE: Locale = "es";

/**
 * The shape of the message catalog: the same keys as `es`, each mapping to a
 * string. `en` is typed as this so a missing/extra key is a compile error, while
 * the values stay free strings (not `es`'s literal types).
 */
export type MessageKey = keyof typeof es;
export type Messages = Record<MessageKey, string>;

const DICTS: Record<Locale, Messages> = { es, en };

/**
 * Translate `key` for `locale`, interpolating `{var}` placeholders.
 * Falls back to Spanish, then to the raw key, so a missing translation never
 * blanks the UI.
 */
export function t(locale: Locale, key: MessageKey, vars?: Record<string, string | number>): string {
  const dict = DICTS[locale] ?? DICTS[DEFAULT_LOCALE];
  let str: string = (dict[key] ?? es[key] ?? key) as string;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replace(new RegExp(`\\{${k}\\}`, "g"), String(v));
    }
  }
  return str;
}

/** Map any BCP-47-ish tag (e.g. "en-US", "es-AR") to a supported locale, or null. */
export function normalizeLocale(raw: string | null | undefined): Locale | null {
  if (!raw) return null;
  const low = String(raw).toLowerCase();
  if (low.startsWith("en")) return "en";
  if (low.startsWith("es")) return "es";
  return null;
}

interface ResolveInput {
  /** Stored on the user's profile (highest priority when signed in). */
  profileLocale?: string | null;
  /** Persisted choice (localStorage / cookie). */
  stored?: string | null;
  /** Browser language (navigator.language / Accept-Language). */
  navigator?: string | null;
}

/** Resolve the effective locale: profile → stored → browser → default. */
export function resolveLocale(input: ResolveInput): Locale {
  return (
    normalizeLocale(input.profileLocale) ??
    normalizeLocale(input.stored) ??
    normalizeLocale(input.navigator) ??
    DEFAULT_LOCALE
  );
}
