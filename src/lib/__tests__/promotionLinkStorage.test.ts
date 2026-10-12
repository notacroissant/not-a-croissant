// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PROMOTION_STORAGE_KEY } from "../promotionLink";
let client: typeof import("../promotionLinkClient");
beforeEach(async () => {
  vi.resetModules(); sessionStorage.clear(); document.cookie = "nac_linked_promotion=; path=/; max-age=0";
  window.history.replaceState({}, "", "/app");
  client = await import("../promotionLinkClient");
});
afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); document.cookie = "nac_linked_promotion=; path=/; max-age=0"; });
it("captures an explicit code and removes only the consumed parameters", () => {
  window.history.replaceState({ keep: true }, "", "/app?promo=malvinas&lang=es&utm_source=socio#shop-products");
  client.capturePromotionLocation();
  expect(client.getPromotionLink().code).toBe("MALVINAS");
  expect(location.search).toBe("?lang=es&utm_source=socio"); expect(location.hash).toBe("#shop-products");
  expect(history.state).toEqual({ keep: true });
  expect(JSON.parse(sessionStorage.getItem(PROMOTION_STORAGE_KEY)!)).toEqual({ code: "MALVINAS", expiresAt: expect.any(Number) });
});
it("keeps a code across login and restores it from the cookie after a reload", async () => {
  client.selectPromotionLink("MALVINAS");
  window.history.replaceState({}, "", "/login?next=%2Fapp%2Fcheckout");
  client.capturePromotionLocation(); expect(client.getPromotionLink().code).toBe("MALVINAS");
  sessionStorage.clear(); vi.resetModules(); const reloaded = await import("../promotionLinkClient");
  reloaded.hydratePromotionLink(); expect(reloaded.getPromotionLink().code).toBe("MALVINAS");
});
it("replaces, never stacks, and does not resurrect a removed code", () => {
  client.selectPromotionLink("MALVINAS");
  window.history.replaceState({}, "", "/app?promo=REDHOOK"); client.capturePromotionLocation();
  expect(client.getPromotionLink().code).toBe("REDHOOK");
  client.clearPromotionLink(); client.capturePromotionLocation();
  expect(client.getPromotionLink().code).toBeNull(); expect(sessionStorage.getItem(PROMOTION_STORAGE_KEY)).toBeNull();
  expect(document.cookie).not.toContain("nac_linked_promotion=");
});
it("an older order cannot clear a newer link selection", () => {
  client.selectPromotionLink("REDHOOK"); client.clearPromotionLink("MALVINAS");
  expect(client.getPromotionLink().code).toBe("REDHOOK");
});
it("rejects conflicting codes without retaining the previous benefit", () => {
  client.selectPromotionLink("MALVINAS");
  window.history.replaceState({}, "", "/app?promo=MALVINAS&promo=REDHOOK"); client.capturePromotionLocation();
  expect(client.getPromotionLink()).toMatchObject({ code: null, invalid: true });
});
it("works in memory and with the cookie fallback when session storage is blocked", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  client.hydratePromotionLink(); client.selectPromotionLink("MALVINAS");
  expect(client.getPromotionLink().code).toBe("MALVINAS"); expect(document.cookie).toContain("nac_linked_promotion=");
});
