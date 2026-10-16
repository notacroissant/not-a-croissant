// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG } from "../catalog";
import { t as translate, type Locale, type MessageKey } from "../i18n";
import type { Product } from "../types";
import type { ReferralOffer } from "../referralOffer";

const state = vi.hoisted(() => ({
  locale: "es" as Locale,
  catalog: [] as Product[],
  subscription: null as Record<string, unknown> | null,
  offers: [] as ReferralOffer[],
  activation: true,
  getToken: vi.fn(), share: vi.fn(), copy: vi.fn(),
}));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ getToken: state.getToken, profile: { address: { line1: "Test address" } } }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ catalog: state.catalog }) }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: state.locale, t: (key: MessageKey, vars?: Record<string, string | number>) => translate(state.locale, key, vars) }) }));
vi.mock("@/components/ui/Icon", () => ({ IconLabel: ({ children }: { children: React.ReactNode }) => createElement("span", null, children) }));
import SubscriptionCard from "@/components/portal/SubscriptionCard";
import ReferralCard from "@/components/portal/ReferralCard";

let node: HTMLDivElement, root: Root;
const api = vi.fn(async (url: unknown, init?: RequestInit) => {
  if (String(url) === "/api/subscription") {
    return Response.json(init?.method === "POST" ? { ok: true } : { subscription: state.subscription, upcoming: { generationAt: Date.parse("2026-10-19T13:00:00Z"), batchDate: "2026-10-23", pickupDate: "2026-10-23", deliveryDate: "2026-10-24", deliveryFeeCents: 1000 } });
  }
  if (String(url) === "/api/referral") {
    const offer = state.offers.length > 1 ? state.offers.shift() : state.offers[0];
    return Response.json(offer);
  }
  throw new Error(`Unexpected request: ${String(url)}`);
});
beforeEach(() => {
  vi.clearAllMocks(); state.locale = "es"; state.subscription = null; state.offers = []; state.activation = true;
  state.catalog = structuredClone(CATALOG);
  state.getToken.mockResolvedValue("test-token");
  state.share.mockImplementation(() => {
    if (!state.activation) return Promise.reject(new DOMException("User gesture required", "NotAllowedError"));
    state.activation = false;
    return Promise.resolve();
  });
  state.copy.mockImplementation(() => state.activation ? Promise.resolve() : Promise.reject(new DOMException("User gesture required", "NotAllowedError")));
  vi.stubGlobal("fetch", api);
  Object.defineProperty(navigator, "share", { configurable: true, value: state.share });
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: state.copy } });
  Object.defineProperty(navigator, "userActivation", { configurable: true, value: { get isActive() { return state.activation; } } });
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const mount = async (component: typeof SubscriptionCard | typeof ReferralCard) => { await act(async () => root.render(createElement(component))); };
const button = (label: string) => [...node.querySelectorAll("button")].find(b => b.textContent?.trim() === label);
const click = async (element: HTMLButtonElement | undefined | null) => { expect(element).toBeTruthy(); await act(async () => element!.click()); };
const message = (key: MessageKey, vars?: Record<string, string | number>) => translate(state.locale, key, vars);
const lastPost = () => {
  const call = api.mock.calls.find(([, init]) => init?.method === "POST");
  return call ? JSON.parse(String(call[1]?.body)) : null;
};
const available: ReferralOffer = { code: "TEST-CODE", status: "active", canShare: true, uses: 2, usageLimit: 10, remainingUses: 8, expiresAt: Date.parse("2099-12-31T12:00:00Z"), startsAt: null };

describe("subscription selection UI", () => {
  it("steps pastry cream from zero to its minimum and saves exactly three", async () => {
    await mount(SubscriptionCard);
    const name = state.catalog.find(p => p.id === "cp")!.nameEs;
    await click(node.querySelector<HTMLButtonElement>(`button[aria-label="${message("account.subIncrease", { name })}"]`));
    await click(button(message("account.subActivate")));
    expect(lastPost()).toMatchObject({ items: { cp: 3 }, active: true });
  });
  it("offers half-dozen increments and removes a line when stepping below its minimum", async () => {
    state.catalog.find(p => p.id === "cf")!.minQty = 0.5;
    await mount(SubscriptionCard);
    const name = state.catalog.find(p => p.id === "cf")!.nameEs;
    const increase = () => node.querySelector<HTMLButtonElement>(`button[aria-label="${message("account.subIncrease", { name })}"]`);
    const decrease = () => node.querySelector<HTMLButtonElement>(`button[aria-label="${message("account.subDecrease", { name })}"]`);
    await click(increase()); await click(decrease());
    expect(button(message("account.subActivate"))?.disabled).toBe(true);
    await click(increase()); await click(button(message("account.subActivate")));
    expect(lastPost()).toMatchObject({ items: { cf: 0.5 } });
  });
  it("explains a delivery minimum without blocking the pause action", async () => {
    state.subscription = { items: { dl: 11 }, fulfillment: "delivery", active: true };
    await mount(SubscriptionCard);
    expect(node.textContent).toContain("falta 1 medialuna");
    expect(button(message("account.subSave"))?.disabled).toBe(true);
    await click(button(message("account.subPause")));
    expect(lastPost()).toMatchObject({ active: false });
  });
  it("requires review of an unavailable line instead of silently omitting it", async () => {
    state.subscription = { items: { dl: 12, removed: 3 }, fulfillment: "delivery", active: true };
    await mount(SubscriptionCard);
    expect(node.textContent).toContain("removed ya no está disponible");
    expect(button(message("account.subSave"))?.disabled).toBe(true);
    await click(button(message("account.subRemoveUnavailable")));
    await click(button(message("account.subSave")));
    expect(lastPost()).toMatchObject({ items: { dl: 12 } });
  });
  it("shows why the cron skipped the latest order in the customer's language", async () => {
    state.locale = "en";
    state.subscription = { items: { dl: 12 }, fulfillment: "delivery", active: true, lastOrderIssue: { code: "PRODUCT_MINIMUM", nameEn: "Pastry cream", unit: "unit", minimumQty: 6 } };
    await mount(SubscriptionCard);
    expect(node.textContent).toContain("Your latest weekly order was not created:");
    expect(node.textContent).toContain("minimum order for Pastry cream is 6 u");
  });
});

describe("referral sharing UI", () => {
  it.each(["es", "en"] as const)("removes the discount promise and Share action for invalid codes in %s", async locale => {
    state.locale = locale;
    for (const status of ["expired", "exhausted", "paused"] as const) {
      state.offers = [{ ...available, status, canShare: false }];
      await mount(ReferralCard);
      expect(button(message("account.refShare"))).toBeUndefined();
      expect(node.textContent).not.toContain("10%");
      const key = { expired: "account.refExpired", exhausted: "account.refExhausted", paused: "account.refPaused" }[status] as MessageKey;
      expect(node.textContent).toContain(message(key));
      await act(async () => root.render(null));
    }
    expect(state.share).not.toHaveBeenCalled(); expect(state.copy).not.toHaveBeenCalled();
  });
  it("rechecks availability before sharing an offer that changed while the card was open", async () => {
    state.offers = [available, { ...available, status: "exhausted", canShare: false, uses: 10, remainingUses: 0 }];
    await mount(ReferralCard);
    await click(button(message("account.refShare")));
    expect(api).toHaveBeenCalledTimes(2);
    expect(node.textContent).toContain(message("account.refExhausted"));
    expect(button(message("account.refShare"))).toBeUndefined();
    expect(state.share).not.toHaveBeenCalled(); expect(state.copy).not.toHaveBeenCalled();
  });
  it("shares an available code only after a successful fresh availability check", async () => {
    state.offers = [available];
    await mount(ReferralCard);
    expect(node.textContent).toContain(message("account.refRemaining", { n: 8 }));
    await click(button(message("account.refShare")));
    expect(api).toHaveBeenCalledTimes(2);
    expect(state.share).toHaveBeenCalledWith({ text: expect.stringContaining("TEST-CODE") });
  });
  it.each(["share", "copy"] as const)("uses a new direct click for %s when the availability request outlives activation", async action => {
    state.offers = [available];
    if (action === "copy") Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
    await mount(ReferralCard);
    let respond!: (response: Response) => void;
    api.mockImplementationOnce(() => new Promise<Response>(resolve => { respond = resolve; }));
    await click(button(message("account.refShare")));
    expect(button(message("account.refChecking"))?.disabled).toBe(true);
    state.activation = false;
    await act(async () => respond(Response.json(available)));
    expect(state.share).not.toHaveBeenCalled(); expect(state.copy).not.toHaveBeenCalled();
    expect(node.textContent).toContain(message(action === "share" ? "account.refShareReady" : "account.refCopyReady"));
    const deliver = action === "share" ? state.share : state.copy;
    state.activation = true;
    await act(async () => {
      button(message(action === "share" ? "account.refShare" : "account.refCopy"))!.click();
      // Fails if a token/network await slips in before the gated browser API.
      expect(deliver).toHaveBeenCalledTimes(1);
      state.activation = false;
    });
    expect(api).toHaveBeenCalledTimes(2);
    expect(node.querySelector('[role="alert"]')).toBeNull();
    if (action === "copy") expect(button(message("account.refCopied"))).toBeDefined();
  });
  it("waits for another click before copying when the native share consumes activation and fails", async () => {
    state.offers = [available];
    state.share.mockImplementationOnce(() => {
      state.activation = false;
      return Promise.reject(new DOMException("Share unavailable", "DataError"));
    });
    await mount(ReferralCard);
    await click(button(message("account.refShare")));
    expect(state.share).toHaveBeenCalledTimes(1);
    expect(state.copy).not.toHaveBeenCalled();
    expect(node.textContent).toContain(message("account.refCopyReady"));
    state.activation = true;
    await act(async () => {
      button(message("account.refCopy"))!.click();
      expect(state.copy).toHaveBeenCalledTimes(1);
      state.activation = false;
    });
    expect(api).toHaveBeenCalledTimes(2);
    expect(button(message("account.refCopied"))).toBeDefined();
  });
  it("rechecks an old prepared result and never shares a code the API now declares exhausted", async () => {
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    state.offers = [available];
    await mount(ReferralCard);
    state.activation = false;
    await click(button(message("account.refShare")));
    expect(node.textContent).toContain(message("account.refShareReady"));
    clock.mockReturnValue(now + 31_000);
    state.offers = [{ ...available, status: "exhausted", canShare: false, uses: 10, remainingUses: 0 }];
    state.activation = true;
    await click(button(message("account.refShare")));
    expect(api).toHaveBeenCalledTimes(3);
    expect(node.textContent).toContain(message("account.refExhausted"));
    expect(button(message("account.refShare"))).toBeUndefined();
    expect(state.share).not.toHaveBeenCalled(); expect(state.copy).not.toHaveBeenCalled();
  });
});
