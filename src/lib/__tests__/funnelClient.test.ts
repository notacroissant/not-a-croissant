// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { funnelSource } from "../funnel";
import { funnelHeaders, pauseFunnel, setFunnelOptOut, trackFunnel } from "../funnelClient";
beforeEach(() => {
  sessionStorage.clear(); localStorage.clear(); pauseFunnel();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "0" });
  setFunnelOptOut(false);
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
it("keeps one session across stage reloads and sends no URL or personal fields", async () => {
  await trackFunnel("visit", null); const first = funnelHeaders();
  await trackFunnel("cart", null); await trackFunnel("cart", null); await trackFunnel("visit", null);
  expect(fetch).toHaveBeenCalledTimes(2); expect(funnelHeaders()).toEqual(first);
  const body = JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body));
  expect(Object.keys(body).sort()).toEqual(["consent", "device", "id", "source", "stage"]);
});
it("starts a new session after inactivity and retries failed measurement without throwing", async () => {
  vi.useFakeTimers(); await trackFunnel("visit", null); const first = funnelHeaders();
  vi.advanceTimersByTime(31 * 60000); expect(funnelHeaders()).toEqual({});
  vi.mocked(fetch).mockRejectedValueOnce(new Error("blocked")); await trackFunnel("cart", null); await trackFunnel("cart", null);
  expect(funnelHeaders()).not.toEqual(first); expect(fetch).toHaveBeenCalledTimes(3);
});
it("preserves guest attribution while the new auth profile loads, without creating a new visit", async () => {
  expect(funnelHeaders()).toEqual({});
  await trackFunnel("checkout", null); const beforeLogin = funnelHeaders();
  pauseFunnel(); // Auth changed; the guest profile has not arrived yet.
  expect(funnelHeaders()).toEqual(beforeLogin); expect(fetch).toHaveBeenCalledTimes(1);
  setFunnelOptOut(true); expect(funnelHeaders()).toEqual({});
});
it("honors opt-out, browser privacy and staff exclusion even after logout", async () => {
  setFunnelOptOut(true); await Promise.resolve(); vi.mocked(fetch).mockClear(); await trackFunnel("visit", null); expect(fetch).not.toHaveBeenCalled(); expect(funnelHeaders()).toEqual({});
  setFunnelOptOut(false); Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "1" });
  await trackFunnel("visit", null); expect(fetch).not.toHaveBeenCalled();
  Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "0" });
  pauseFunnel(true); await trackFunnel("visit", null); expect(fetch).not.toHaveBeenCalled();
});
it("reduces referrers and campaign values to a safe vocabulary", () => {
  expect(funnelSource("https://www.notacroissant.com?utm_source=ig&email=private", "")).toBe("instagram");
  expect(funnelSource("https://www.notacroissant.com?utm_source=someone@example.com", "")).toBe("other");
  expect(funnelSource("https://www.notacroissant.com", "https://l.instagram.com/private?token=secret")).toBe("instagram");
  expect(funnelSource("https://www.notacroissant.com", "https://notacroissant.com/app")).toBe("direct");
});
