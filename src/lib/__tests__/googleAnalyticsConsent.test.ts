// @vitest-environment jsdom
import { beforeEach, afterEach, expect, it, vi } from "vitest";
vi.mock("../googleAnalytics", () => ({ GOOGLE_ANALYTICS_ENABLED: true }));
import { analyticsConsent, choosePrivacy, flushPrivacyRevocations, googleAnalyticsConsent, PRIVACY_KEY } from "../privacyClient";

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, "doNotTrack", { configurable: true, value: "0" });
  Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: false });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
});
afterEach(async () => { await flushPrivacyRevocations(); vi.unstubAllGlobals(); });

it("never upgrades an existing first-party grant to Google without new disclosure and choice", () => {
  expect(googleAnalyticsConsent()).toBe(false);
  choosePrivacy(true);
  expect(analyticsConsent()).not.toBeNull();
  expect(googleAnalyticsConsent()).toBe(false);
  choosePrivacy(true, true);
  expect(googleAnalyticsConsent()).toBe(true);
  choosePrivacy(false, true);
  expect(googleAnalyticsConsent()).toBe(false);
  expect(analyticsConsent()).toBeNull();
});
it("fails closed for GPC and expired or malformed preferences", () => {
  choosePrivacy(true, true);
  expect(googleAnalyticsConsent()).toBe(true);
  Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: true });
  expect(googleAnalyticsConsent()).toBe(false);
  Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: false });
  const saved = JSON.parse(localStorage.getItem(PRIVACY_KEY)!);
  localStorage.setItem(PRIVACY_KEY, JSON.stringify({ ...saved, chosenAt: Date.now() - 181 * 86400000 }));
  expect(googleAnalyticsConsent()).toBe(false);
  localStorage.setItem(PRIVACY_KEY, "{bad");
  expect(googleAnalyticsConsent()).toBe(false);
});
