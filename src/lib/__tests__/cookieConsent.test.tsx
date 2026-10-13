// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ locale: "es" }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => state }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ loading: false, user: null, profile: null }) }));
vi.mock("@vercel/analytics/react", () => ({ Analytics: () => createElement("div", { "data-analytics": "mounted" }) }));
import CookieBanner from "@/components/CookieBanner";
import OptionalAnalytics, { consentedPageview } from "@/components/OptionalAnalytics";
import FunnelPrivacy from "@/components/FunnelPrivacy";
import { analyticsConsent, choosePrivacy, flushPrivacyRevocations, PRIVACY_KEY, privacyPreference } from "../privacyClient";
import { funnelHeaders, trackFunnel } from "../funnelClient";
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear(); state.locale = "es";
  Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "0" });
  Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: false });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); await flushPrivacyRevocations(); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
async function render() { await act(async () => root.render(createElement("div", null, createElement(CookieBanner), createElement(OptionalAnalytics), createElement(FunnelPrivacy, { en: state.locale === "en" })))); }
async function click(text: string) {
  const button = [...host.querySelectorAll("button")].find(b => b.textContent === text)!;
  expect(button).toBeTruthy(); await act(async () => button.click());
}
function choiceButton(choice: "analytics" | "necessary") {
  const buttons = host.querySelectorAll<HTMLButtonElement>(`.cookie-banner button[data-cookie-choice="${choice}"]`);
  expect(buttons).toHaveLength(1);
  return buttons[0];
}
// Exercise the real action independently of marketing copy. Copy and visible
// explanations have their own assertions below; no consent checks are removed.
async function clickChoice(choice: "analytics" | "necessary") {
  const button = choiceButton(choice);
  expect(button.disabled).toBe(false);
  await act(async () => button.click());
}
it("defaults to essential only, including legacy opt-out=0, with no analytics request or script", async () => {
  localStorage.setItem("nac_funnel_opt_out", "0");
  await render(); await trackFunnel("visit", null);
  expect(host.querySelector("#cookie-title")?.textContent).toBe("TENEMOS COOKIES. PERO NO SE COMEN.");
  expect(host.querySelector("[data-analytics]")).toBeNull(); expect(fetch).not.toHaveBeenCalled();
  expect(funnelHeaders()).toEqual({}); expect(sessionStorage.getItem("nac_funnel_v1")).toBeNull();
});
it("only necessary dismisses the banner and persists across reloads without touching essential storage", async () => {
  localStorage.setItem("nac_cart", "keep"); localStorage.setItem("nac_locale", "es");
  await render(); await clickChoice("necessary");
  expect(host.querySelector(".cookie-banner")).toBeNull(); expect(privacyPreference()?.analytics).toBe(false);
  await render(); expect(host.querySelector(".cookie-banner")).toBeNull();
  expect(localStorage.getItem("nac_cart")).toBe("keep"); expect(localStorage.getItem("nac_locale")).toBe("es");
  await trackFunnel("checkout", null); expect(fetch).not.toHaveBeenCalled();
});
it("dismisses an unanswered banner on an outside click without consuming the shop action or granting consent", async () => {
  await render();
  const shop = document.createElement("button"), action = vi.fn();
  shop.textContent = "Continue shopping"; shop.addEventListener("click", action); host.append(shop);
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  await act(async () => { shop.dispatchEvent(event); });
  expect(action).toHaveBeenCalledOnce(); expect(event.defaultPrevented).toBe(false);
  expect(host.querySelector(".cookie-banner")).toBeNull(); expect(privacyPreference()?.analytics).toBe(false);
  expect(host.querySelector("[data-analytics]")).toBeNull(); await trackFunnel("visit", null); expect(fetch).not.toHaveBeenCalled();
  await render(); expect(host.querySelector(".cookie-banner")).toBeNull();
});
it("does not dismiss for inside clicks or touch scrolling, and still accepts only through the button", async () => {
  await render();
  await act(async () => {
    host.querySelector<HTMLElement>("#cookie-title")!.click();
    host.querySelector<HTMLElement>(".cookie-banner-joke")!.click();
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    document.body.dispatchEvent(new Event("touchmove", { bubbles: true }));
  });
  expect(host.querySelector(".cookie-banner")).not.toBeNull(); expect(privacyPreference()).toBeNull(); expect(fetch).not.toHaveBeenCalled();
  await clickChoice("analytics"); expect(analyticsConsent()).not.toBeNull();
});
it("keeps an existing explicit choice when reopened preferences are dismissed outside", async () => {
  await render(); await clickChoice("analytics");
  const original = analyticsConsent();
  await click("Preferencias de cookies"); expect(host.querySelector(".cookie-banner")).not.toBeNull();
  await act(async () => document.body.click());
  expect(host.querySelector(".cookie-banner")).toBeNull(); expect(analyticsConsent()).toEqual(original);
  await click("Preferencias de cookies"); await clickChoice("necessary");
  expect(analyticsConsent()).toBeNull();
});
it("accepts both analytics systems, then truly withdraws via the same preferences", async () => {
  await render(); await clickChoice("analytics");
  const original = analyticsConsent()!;
  expect(host.querySelector("[data-analytics]")).not.toBeNull();
  await trackFunnel("visit", null); expect(funnelHeaders()["X-NAC-Visit"]).toBeTruthy();
  const page = { type: "pageview" as const, url: "https://www.notacroissant.com/app?email=private#token" };
  expect(consentedPageview(page)?.url).toBe("https://www.notacroissant.com/app");
  expect(consentedPageview({ ...page, url: "https://www.notacroissant.com/guest?token=private" })).toBeNull();
  await click("Preferencias de cookies"); expect(document.activeElement).toBe(host.querySelector(".cookie-banner"));
  await clickChoice("necessary");
  expect(host.querySelector("[data-analytics]")).toBeNull(); expect(consentedPageview(page)).toBeNull(); expect(funnelHeaders()).toEqual({});
  expect(vi.mocked(fetch).mock.calls.some(call => JSON.parse(String(call[1]?.body)).consentId === original.id)).toBe(true);
  await click("Preferencias de cookies"); await clickChoice("analytics");
  expect(analyticsConsent()?.id).not.toBe(original.id);
});
it("reacts to a necessary-only choice made in another tab", async () => {
  choosePrivacy(true); await render(); expect(host.querySelector("[data-analytics]")).not.toBeNull();
  const old = localStorage.getItem(PRIVACY_KEY)!;
  await act(async () => {
    localStorage.setItem(PRIVACY_KEY, JSON.stringify({ ...JSON.parse(old), analytics: false }));
    window.dispatchEvent(new StorageEvent("storage", { key: PRIVACY_KEY, oldValue: old, newValue: localStorage.getItem(PRIVACY_KEY) }));
  });
  expect(host.querySelector("[data-analytics]")).toBeNull(); expect(host.textContent).toContain("desactivada");
});
it("honors GPC even with a previous grant and requires a new explicit grant after the signal", async () => {
  choosePrivacy(true);
  Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: true });
  await render(); expect(analyticsConsent()).toBeNull(); expect(host.querySelector("[data-analytics]")).toBeNull();
  Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: false });
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(analyticsConsent()).toBeNull();
});
it("expires old choices instead of inferring new consent", async () => {
  vi.useFakeTimers(); choosePrivacy(true); await render();
  await act(async () => { vi.advanceTimersByTime(180 * 86400000 + 1); });
  expect(host.querySelector(".cookie-banner")).not.toBeNull(); expect(host.querySelector("[data-analytics]")).toBeNull();
});
it("fails closed and explains blocked preference storage", async () => {
  await render();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  await clickChoice("analytics");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("No pudimos guardar");
  expect(host.querySelector("[data-analytics]")).toBeNull(); await trackFunnel("visit", null); expect(funnelHeaders()).toEqual({});
});
it("supports the same explicit choices in English", async () => {
  state.locale = "en"; await render();
  expect(host.querySelector("#cookie-title")?.textContent).toBe("WE HAVE COOKIES. BUT YOU CAN'T EAT THEM.");
  await clickChoice("necessary"); expect(host.querySelector(".cookie-banner")).toBeNull();
});
it.each(["es", "en"])("pairs the joke with visible, unambiguous consent choices (%s)", async locale => {
  state.locale = locale; await render();
  const accept = choiceButton("analytics"), reject = choiceButton("necessary");
  expect(accept.textContent).toContain(locale === "en" ? "SURE, WHY NOT?" : "VALE, ¿POR QUÉ NO?");
  expect(reject.textContent).toContain(locale === "en" ? "NO, THANKS" : "NO, GRACIAS");
  expect(accept.querySelector(".cookie-banner-choice-purpose")?.textContent).toBe(locale === "en" ? "Accept optional analytics" : "Aceptar analítica opcional");
  expect(reject.querySelector(".cookie-banner-choice-purpose")?.textContent).toBe(locale === "en" ? "Reject optional analytics" : "Rechazar analítica opcional");
  expect(accept.className).toBe(reject.className);
  expect(accept.tabIndex).toBe(0); expect(reject.tabIndex).toBe(0);
  expect(host.querySelector("#cookie-description")?.textContent).toContain(locale === "en" ? "You can shop either way" : "Puedes comprar con cualquiera de las dos opciones");
  expect(host.querySelector('.cookie-banner a[href="/privacy#purchase-measurement"]')).not.toBeNull();
  await clickChoice("analytics");
  expect(analyticsConsent()).not.toBeNull(); expect(host.querySelector("[data-analytics]")).not.toBeNull();
  await click(locale === "en" ? "Cookie preferences" : "Preferencias de cookies");
  await clickChoice("necessary");
  expect(analyticsConsent()).toBeNull(); expect(host.querySelector("[data-analytics]")).toBeNull();
});
it.each(["doNotTrack", "globalPrivacyControl"])("cannot override a browser privacy signal through the accept button (%s)", async signal => {
  Object.defineProperty(navigator, signal, { configurable: true, value: signal === "doNotTrack" ? "1" : true });
  await render();
  const accept = choiceButton("analytics");
  expect(accept.disabled).toBe(true); expect(choiceButton("necessary").disabled).toBe(false);
  await act(async () => accept.click());
  expect(analyticsConsent()).toBeNull(); expect(host.querySelector("[data-analytics]")).toBeNull();
  await trackFunnel("visit", null); expect(fetch).not.toHaveBeenCalled();
  await clickChoice("necessary"); expect(privacyPreference()?.analytics).toBe(false);
});
