// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Locale } from "../i18n";

const state = vi.hoisted(() => ({
  profile: null as { uid: string; locale: Locale; guest?: boolean } | null,
  refresh: vi.fn(), push: vi.fn(),
}));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ profile: state.profile }) }));
vi.mock("@/components/useSiteText", () => ({ useSiteTextOverrides: () => ({}) }));
vi.mock("next/navigation", () => {
  const router = { refresh: state.refresh, push: state.push };
  return { useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search) };
});
import { I18nProvider, useI18n } from "@/context/I18nContext";
import LangToggle from "@/components/LangToggle";

function Portal() {
  const { locale, t, setLocale } = useI18n();
  return <section data-locale={locale}>
    <h1>{t("nav.store")}</h1>
    <button onClick={() => setLocale(locale === "es" ? "en" : "es")}>Portal language</button>
  </section>;
}
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.clearAllMocks(); state.refresh.mockReset(); state.push.mockReset(); state.profile = null;
  window.history.replaceState(null, "", "/app/account");
  state.push.mockImplementation((url: string) => window.history.pushState(null, "", url));
  localStorage.clear(); document.cookie = "nac_locale=; path=/; max-age=0";
  vi.spyOn(navigator, "language", "get").mockReturnValue("en-US");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  localStorage.clear(); document.cookie = "nac_locale=; path=/; max-age=0";
  window.history.replaceState(null, "", "/");
});
async function render(landingLocale?: Locale, initialLocale?: Locale) {
  await act(async () => root.render(<I18nProvider initialLocale={initialLocale}>
    {landingLocale && <LangToggle locale={landingLocale} />}
    <Portal />
  </I18nProvider>));
}
async function click(label: string) {
  const control = [...host.querySelectorAll<HTMLButtonElement | HTMLAnchorElement>("button, a")].find(b => b.textContent === label);
  expect(control).toBeTruthy();
  await act(async () => control!.click());
}
const locale = () => host.querySelector("[data-locale]")?.getAttribute("data-locale");

describe("stored language preference on portal and nonindexed pages", () => {
  it.each([
    ["es", "en", false], ["en", "es", false],
    ["es", "en", true], ["en", "es", true],
  ] as const)("retains %s → %s across client navigation (account: %s)", async (from, to, account) => {
    localStorage.setItem("nac_locale", from); document.cookie = `nac_locale=${from}; path=/`;
    const originalProfile = account ? Object.freeze({ uid: "account-1", locale: from }) : null;
    state.profile = originalProfile;
    await render(from);
    expect(locale()).toBe(from);
    await click(to.toUpperCase());
    expect(locale()).toBe(to);
    expect(localStorage.getItem("nac_locale")).toBe(to);
    expect(document.cookie).toContain(`nac_locale=${to}`);
    expect(state.refresh).toHaveBeenCalledTimes(1);
    expect(state.push).not.toHaveBeenCalled();
    await render();
    expect(locale()).toBe(to);
    expect(host.querySelector("h1")?.textContent).toBe(to === "en" ? "Store" : "Tienda");
    expect(state.profile).toBe(originalProfile);
    if (originalProfile) expect(originalProfile.locale).toBe(from);
  });
  it("aligns an old localStorage value with the cookie used to render the public page", async () => {
    localStorage.setItem("nac_locale", "en"); document.cookie = "nac_locale=es; path=/";
    state.profile = Object.freeze({ uid: "account-1", locale: "en" });
    await render("es"); expect(locale()).toBe("es");
    expect(localStorage.getItem("nac_locale")).toBe("es");
    await render(); expect(locale()).toBe("es");
  });
  it("treats clicking the already-visible language as an explicit choice", async () => {
    state.profile = Object.freeze({ uid: "account-1", locale: "en" });
    await render("es"); expect(locale()).toBe("en");
    await click("ES"); expect(locale()).toBe("es");
    expect(document.cookie).toContain("nac_locale=es");
    expect(state.refresh).toHaveBeenCalledTimes(1);
    await render(); expect(locale()).toBe("es");
  });
  it.each([false, true])("keeps a stored choice when a late profile arrives (guest: %s)", async guest => {
    localStorage.setItem("nac_locale", "es");
    await render(); expect(locale()).toBe("es");
    state.profile = Object.freeze({ uid: guest ? "guest_1" : "account-1", guest, locale: "en" });
    await render(); expect(locale()).toBe("es");
    await click("Portal language"); expect(locale()).toBe("en");
    state.profile = Object.freeze({ ...state.profile, locale: "es" });
    await render(); expect(locale()).toBe("en"); expect(state.profile.locale).toBe("es");
  });
  it("uses the account default when there has been no device choice", async () => {
    await render(); expect(locale()).toBe("en");
    state.profile = Object.freeze({ uid: "account-1", locale: "es" });
    await render(); expect(locale()).toBe("es");
    expect(localStorage.getItem("nac_locale")).toBeNull();
  });
  it("restores a portal choice on a full remount despite a different profile default", async () => {
    state.profile = Object.freeze({ uid: "account-1", locale: "es" });
    await render(); await click("Portal language"); expect(locale()).toBe("en");
    await act(async () => root.render(null)); await render("en");
    expect(locale()).toBe("en"); expect(document.cookie).toContain("nac_locale=en");
  });
  it("refreshes cached server content after choosing from the portal, using the updated cookie", async () => {
    localStorage.setItem("nac_locale", "es"); document.cookie = "nac_locale=es; path=/";
    await render();
    state.refresh.mockImplementation(() => { expect(document.cookie).toContain("nac_locale=en"); });
    await click("Portal language"); expect(state.refresh).toHaveBeenCalledTimes(1);
    await render("en");
    expect(host.querySelector('button[aria-pressed="true"]')?.textContent).toBe("EN");
    expect(locale()).toBe("en"); expect(state.refresh).toHaveBeenCalledTimes(1);
  });
  it("retains the cookie and live choice when localStorage is unavailable", async () => {
    document.cookie = "nac_locale=es; path=/";
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("Blocked", "SecurityError"); });
    await render("es"); expect(locale()).toBe("es");
    await click("EN"); expect(locale()).toBe("en"); expect(document.cookie).toContain("nac_locale=en");
    await render(); expect(locale()).toBe("en");
  });
  it("receives an explicit choice from another tab without waiting for a profile update", async () => {
    localStorage.setItem("nac_locale", "es"); state.profile = Object.freeze({ uid: "account-1", locale: "es" });
    await render();
    await act(async () => {
      localStorage.setItem("nac_locale", "en"); document.cookie = "nac_locale=en; path=/";
      window.dispatchEvent(new StorageEvent("storage", { key: "nac_locale", newValue: "en", storageArea: localStorage }));
    });
    expect(locale()).toBe("en"); await render(); expect(locale()).toBe("en");
  });
});

describe("explicit public language URLs", () => {
  it.each(["/guest", "/app/checkout", "/app/pay", "/app/orders"])("preserves the linked language on %s and allows switching", async path => {
    window.history.replaceState(null, "", `${path}?order=test&lang=en#private-fragment`);
    document.cookie = "nac_locale=es; path=/";
    localStorage.setItem("nac_locale", "es");
    localStorage.setItem("nac_cart_v1", '{"cf":1}');
    state.profile = Object.freeze({ uid: "account-1", locale: "es" });
    await render(undefined, "es");
    expect(locale()).toBe("en");
    await click("Portal language"); await render(undefined, "es");
    expect(locale()).toBe("es");
    expect(window.location.search).toBe("?order=test&lang=es");
    expect(window.location.hash).toBe("#private-fragment");
    expect(localStorage.getItem("nac_cart_v1")).toBe('{"cf":1}');
    window.history.pushState(null, "", "/app/account"); await render();
    expect(locale()).toBe("es");
  });
  it.each(["en", "es"] as const)("renders %s independently of conflicting cookies and account defaults", async lang => {
    const other = lang === "en" ? "es" : "en";
    window.history.replaceState(null, "", `/medialunas?lang=${lang}`);
    document.cookie = `nac_locale=${other}; path=/`; localStorage.setItem("nac_locale", other);
    state.profile = Object.freeze({ uid: "account-1", locale: other });
    await render(lang, lang);
    expect(locale()).toBe(lang); expect(document.documentElement.lang).toBe(lang);
    expect(host.querySelector(`a[hreflang="${lang}"]`)?.getAttribute("href")).toBe(`/medialunas?lang=${lang}`);
  });
  it("switches on the same path, preserves tracking and the cart, and survives stale layout props", async () => {
    window.history.replaceState(null, "", "/app?coupon=TEAM&lang=es#cart");
    localStorage.setItem("nac_cart_v1", '{"cf":1}');
    await render("es", "es"); await click("EN");
    expect(state.push).toHaveBeenCalledWith("/app?coupon=TEAM&lang=en#cart", { scroll: false });
    await render("en", "es");
    expect(locale()).toBe("en"); expect(document.documentElement.lang).toBe("en");
    expect(localStorage.getItem("nac_cart_v1")).toBe('{"cf":1}');
    expect(host.querySelector('a[aria-current="page"]')?.textContent).toBe("EN");
    await click("ES"); await render("es", "es"); expect(locale()).toBe("es");
  });
  it("follows client navigation between explicit URLs without remounting the shared provider", async () => {
    window.history.replaceState(null, "", "/?lang=en"); await render("en", "en");
    window.history.pushState(null, "", "/medialunas?lang=es"); await render("es", "en");
    expect(locale()).toBe("es"); expect(document.documentElement.lang).toBe("es");
    window.history.pushState(null, "", "/app/checkout"); await render(undefined, "en");
    expect(locale()).toBe("es");
  });
  it("does not replace an explicitly linked language when another tab changes preference", async () => {
    window.history.replaceState(null, "", "/?lang=en"); await render("en", "en");
    await act(async () => {
      document.cookie = "nac_locale=es; path=/"; localStorage.setItem("nac_locale", "es");
      window.dispatchEvent(new StorageEvent("storage", { key: "nac_locale", newValue: "es", storageArea: localStorage }));
    });
    expect(locale()).toBe("en");
  });
});

