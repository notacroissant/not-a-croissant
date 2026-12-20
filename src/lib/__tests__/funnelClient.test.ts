// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { funnelSource } from "../funnel";
import { funnelHeaders, pauseFunnel, setFunnelOptOut, trackFunnel } from "../funnelClient";
beforeEach(() => {
  history.replaceState({}, "", "/");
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
  const site = "https://www.notacroissant.com/";
  expect(funnelSource(site + "?utm_source=chatgpt.com", "")).toBe("chatgpt");
  expect(funnelSource(site + "?utm_source=instagram", "https://chatgpt.com/")).toBe("instagram");
  expect(funnelSource(site + "?utm_source=constructor", "")).toBe("other");
  expect(funnelSource(site, "https://www.perplexity.ai/search/a")).toBe("perplexity");
  expect(funnelSource(site, "https://gemini.google.com/app/")).toBe("gemini");
  expect(funnelSource(site, "https://claude.ai/chat/a")).toBe("claude");
  expect(funnelSource(site, "https://copilot.microsoft.com/")).toBe("copilot");
  expect(funnelSource(site, "https://chat.openai.com/")).toBe("chatgpt");
  expect(funnelSource(site, "https://chatgpt.com.example.org/")).toBe("other");
  expect(funnelSource(site, "https://www.google.com/search?udm=50")).toBe("google");
  expect(funnelSource("https://www.notacroissant.com?utm_source=ig&email=private", "")).toBe("instagram");
  expect(funnelSource("https://www.notacroissant.com?utm_source=someone@example.com", "")).toBe("other");
  expect(funnelSource("https://www.notacroissant.com", "https://l.instagram.com/private?token=secret")).toBe("instagram");
  expect(funnelSource("https://www.notacroissant.com", "https://notacroissant.com/app")).toBe("direct");
});

it("stores only the assistant channel and keeps it on the way to checkout", async () => {
  history.replaceState({}, "", "/bake-at-home?utm_source=chatgpt.com&text=private");
  await trackFunnel("visit", null);
  history.replaceState({}, "", "/app");
  await trackFunnel("cart", null);
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [, init] of vi.mocked(fetch).mock.calls) {
    expect(JSON.parse(String(init?.body)).source).toBe("chatgpt");
    expect(String(init?.body)).not.toMatch(/private|chatgpt\.com|utm_source/);
  }
});

it("retains the first opaque campaign across navigation but never sends campaign names", async () => {
  const first = "12345678-1234-4567-89ab-123456789abc", second = "12345678-1234-4567-89ab-123456789abd";
  history.replaceState({}, "", `/?utm_campaign=${first}&utm_source=instagram&email=private`);
  await trackFunnel("visit", null);
  history.replaceState({}, "", `/app?utm_campaign=${second}&utm_source=qr`);
  await trackFunnel("cart", null);
  for (const call of vi.mocked(fetch).mock.calls) {
    const body = JSON.parse(String(call[1]?.body));
    expect(body.campaignId).toBe(first); expect(body.source).toBe("instagram"); expect(JSON.stringify(body)).not.toContain("private");
  }
});
it("does not capture campaign data without consent and ignores free text campaign ids", async () => {
  setFunnelOptOut(true); await Promise.resolve(); vi.mocked(fetch).mockClear();
  history.replaceState({}, "", "/?utm_campaign=12345678-1234-4567-89ab-123456789abc");
  await trackFunnel("visit", null); expect(fetch).not.toHaveBeenCalled(); expect(sessionStorage.getItem("nac_funnel_v1")).toBeNull();
  setFunnelOptOut(false); history.replaceState({}, "", "/?utm_campaign=private@email.com");
  await trackFunnel("visit", null);
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls.at(-1)?.[1]?.body))).not.toHaveProperty("campaignId");
});

it("reports recent interaction without recounting stages, throttles repeats and allows going back", async () => {
  vi.useFakeTimers();
  await trackFunnel("checkout", null, "details");
  await trackFunnel("checkout", null, "details");
  expect(fetch).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(15_000);
  await trackFunnel("checkout", null, "details");
  await trackFunnel("checkout", null, "payment");
  await trackFunnel("cart", null, "cart");
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(vi.mocked(fetch).mock.calls.map(call => JSON.parse(String(call[1]?.body)).activity)).toEqual(["details", "details", "payment", "cart"]);
  expect(Object.keys(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body))).sort()).toEqual(["activity", "consent", "device", "id", "source", "stage"]);
  setFunnelOptOut(true); await Promise.resolve(); vi.mocked(fetch).mockClear();
  await trackFunnel("checkout", null, "payment"); expect(fetch).not.toHaveBeenCalled();
});
