// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www.notacroissant.com/","pretendToBeVisual":true}
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  loading: false, user: null as null | { uid: string }, profile: null as null | { role: string; uid: string },
}));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: "es" }) }));
vi.mock("next/navigation", () => ({ usePathname: () => location.pathname }));
vi.mock("../googleAnalytics", async importOriginal => ({
  ...await importOriginal<typeof import("../googleAnalytics")>(), GOOGLE_ANALYTICS_ENABLED: true,
}));
import CookieBanner from "@/components/CookieBanner";
import OptionalGoogleAnalytics from "@/components/OptionalGoogleAnalytics";
import { choosePrivacy, flushPrivacyRevocations, PRIVACY_KEY } from "../privacyClient";

let root: Root;
const frame = () => document.querySelector("iframe");
async function show(url = "/") {
  history.replaceState({}, "", url);
  await act(async () => root.render(createElement("div", null, createElement(CookieBanner), createElement(OptionalGoogleAnalytics))));
}
function loadFrame() {
  const f = frame()!;
  expect(f.referrerPolicy).toBe("no-referrer");
  // jsdom does not fetch static files. Supply the empty measurement document.
  expect(f.contentDocument!.URL).toBe("https://www.notacroissant.com/page-measurement.html");
  f.contentDocument!.write("<!doctype html><html><head></head><body></body></html>");
  f.dispatchEvent(new Event("load"));
  const script = f.contentDocument!.querySelector("script")!;
  expect(script.src).toBe("https://www.googletagmanager.com/gtag/js?id=G-T7WGQJMNQH");
  expect(script.referrerPolicy).toBe("no-referrer");
  const queue = (f.contentWindow as any).dataLayer as IArguments[];
  return { script, commands: () => queue.map(c => Array.from(c)) };
}
beforeEach(() => {
  sessionStorage.clear(); localStorage.clear();
  auth.loading = false; auth.user = null; auth.profile = null;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
  Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "0" });
  const host = document.createElement("div");
  document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  await flushPrivacyRevocations(); vi.unstubAllGlobals(); document.body.replaceChildren();
});

it("loads only after disclosure, sends one clean public view, then removes the tag on withdrawal", async () => {
  await show("/app?email=secret#private");
  expect(frame()).toBeNull();
  expect(document.querySelector("#cookie-description")?.textContent).toContain("Google Analytics");
  await act(async () => document.querySelector<HTMLButtonElement>('[data-cookie-choice="analytics"]')!.click());
  const { script, commands } = loadFrame();
  script.dispatchEvent(new Event("load"));
  window.dispatchEvent(new Event("focus"));
  expect(commands()).toEqual([
    ["consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" }],
    ["js", expect.any(Date)],
    ["config", "G-T7WGQJMNQH", expect.objectContaining({ send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false })],
    ["event", "page_view", { page_title: "Shop", page_location: "https://www.notacroissant.com/app", page_referrer: "", send_to: "G-T7WGQJMNQH" }],
  ]);
  expect(JSON.stringify(commands())).not.toMatch(/secret|private/);
  await act(async () => { choosePrivacy(false); });
  expect(frame()).toBeNull();
});

it("retains the same tag across public routes, deduplicates and disposes on staff login", async () => {
  choosePrivacy(true, true);
  await show("/");
  const first = frame();
  const { script, commands } = loadFrame();
  script.dispatchEvent(new Event("load"));
  await show("/app?lang=es"); await show("/app?lang=en"); await show("/products/cf");
  expect(frame()).toBe(first);
  const views = commands().filter(command => command[0] === "event");
  expect(views.map(command => command[2].page_title)).toEqual(["Home", "Shop", "Classic medialunas"]);
  expect(views[2][2].page_referrer).toBe("https://www.notacroissant.com/app");
  auth.user = { uid: "a" }; auth.profile = { uid: "a", role: "admin" };
  await show("/products/cf"); expect(frame()).toBeNull();
});

it("never upgrades old consent or tracks staff, unresolved roles, or a staff tab after logout", async () => {
  choosePrivacy(true); await show(); expect(frame()).toBeNull();
  auth.loading = true;
  await act(async () => { choosePrivacy(true, true); });
  expect(frame()).toBeNull();
  auth.loading = false; auth.user = { uid: "staff" };
  await show(); expect(frame()).toBeNull();
  auth.profile = { uid: "other", role: "customer" };
  await show(); expect(frame()).toBeNull();
  auth.profile = { uid: "staff", role: "admin" };
  await show(); expect(frame()).toBeNull();
  sessionStorage.setItem("nac_funnel_internal", "1"); auth.user = null; auth.profile = null;
  await show(); expect(frame()).toBeNull();
});

it("drops slow script callbacks after private navigation or cross-tab withdrawal", async () => {
  choosePrivacy(true, true); await show("/");
  const first = loadFrame();
  await show("/app/checkout?token=secret");
  first.script.dispatchEvent(new Event("load"));
  expect(first.commands()).toHaveLength(1);
  expect(frame()).toBeNull();
  await show("/products/cf"); const next = loadFrame();
  await act(async () => {
    localStorage.removeItem(PRIVACY_KEY);
    window.dispatchEvent(new StorageEvent("storage", { key: PRIVACY_KEY }));
  });
  next.script.dispatchEvent(new Event("load"));
  expect(next.commands()).toHaveLength(1);
  expect(frame()).toBeNull();
});

it("keeps rejected and DNT visits out of Google", async () => {
  await show(); await act(async () => document.body.click()); expect(frame()).toBeNull();
  Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "1" });
  await act(async () => { choosePrivacy(true, true); });
  expect(frame()).toBeNull();
});
