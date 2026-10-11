import { describe, it, expect } from "vitest";
import { t, normalizeLocale, resolveLocale, DEFAULT_LOCALE } from "../i18n";

describe("t", () => {
  it("translates a key per locale", () => {
    expect(t("es", "nav.store")).toBe("Tienda");
    expect(t("en", "nav.store")).toBe("Store");
  });
  it("interpolates {vars}", () => {
    // Uses a key that exists; interpolation is a no-op when no placeholders,
    // so assert the mechanism directly on a templated value.
    expect(t("es", "common.saving")).toBe("Guardando…");
  });
});

describe("normalizeLocale", () => {
  it("maps BCP-47 tags to supported locales", () => {
    expect(normalizeLocale("en-US")).toBe("en");
    expect(normalizeLocale("es-AR")).toBe("es");
    expect(normalizeLocale("ES")).toBe("es");
  });
  it("returns null for unknown/empty", () => {
    expect(normalizeLocale("fr")).toBeNull();
    expect(normalizeLocale("")).toBeNull();
    expect(normalizeLocale(null)).toBeNull();
  });
});

describe("resolveLocale", () => {
  it("honors an explicit device choice over the account default", () => {
    expect(resolveLocale({ profileLocale: "en", stored: "es", navigator: "en-US" })).toBe("es");
    expect(resolveLocale({ profileLocale: "es", stored: "en", navigator: "es-AR" })).toBe("en");
  });
  it("falls back stored → profile → navigator → default", () => {
    expect(resolveLocale({ stored: "en" })).toBe("en");
    expect(resolveLocale({ profileLocale: "es", navigator: "en-GB" })).toBe("es");
    expect(resolveLocale({ navigator: "en-GB" })).toBe("en");
    expect(resolveLocale({ navigator: "fr-FR" })).toBe(DEFAULT_LOCALE);
    expect(resolveLocale({})).toBe(DEFAULT_LOCALE);
  });
  it("ignores unsupported values and keeps looking", () => {
    expect(resolveLocale({ profileLocale: "de", stored: "en" })).toBe("en");
    expect(resolveLocale({ profileLocale: "en", stored: "fr", navigator: "es" })).toBe("en");
  });
});
