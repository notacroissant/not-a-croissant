// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ path: "/app", role: "customer", allowed: true, hasItems: true, token: vi.fn(async () => "customer"), track: vi.fn(), pause: vi.fn(), clear: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => state.path }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ loading: false, user: { getIdToken: state.token }, profile: { role: state.role } }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ hasItems: state.hasItems }) }));
vi.mock("@/lib/privacyClient", () => ({ usePrivacy: () => ({ allowed: state.allowed }) }));
vi.mock("@/lib/funnelClient", () => ({ trackFunnel: state.track, pauseFunnel: state.pause, clearFunnelSession: state.clear }));
import FunnelTracker from "@/components/FunnelTracker";
import { setShoppingStep } from "../shoppingStep";
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  state.path = "/app"; state.role = "customer"; state.allowed = true; state.hasItems = true;
  state.track.mockClear(); state.pause.mockClear(); state.clear.mockClear(); setShoppingStep("details");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const render = async () => { await act(async () => root.render(createElement(FunnelTracker))); };
it.each(["/", "/medialunas", "/catering", "/products/cz"])("counts %s as a visit only, even with a restored cart", async path => {
  state.path = path;
  state.allowed = false;
  await render();
  expect(state.track).not.toHaveBeenCalled();
  state.allowed = true;
  await render();
  expect(state.track).toHaveBeenCalledTimes(1);
  expect(state.track).toHaveBeenCalledWith("visit", "customer", "visit");
});

it("tracks real interactions, never keeps an unattended tab alive with a timer", async () => {
  await render(); expect(state.track).toHaveBeenLastCalledWith("cart", "customer", "cart");
  await act(async () => { vi.advanceTimersByTime(60_000); }); expect(state.track).toHaveBeenCalledTimes(1);
  await act(async () => window.dispatchEvent(new Event("pointerdown"))); expect(state.track).toHaveBeenCalledTimes(2);
  await act(async () => window.dispatchEvent(new Event("keydown"))); expect(state.track).toHaveBeenCalledTimes(2);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
  await act(async () => { vi.advanceTimersByTime(15_000); window.dispatchEvent(new Event("pointerdown")); });
  expect(state.track).toHaveBeenCalledTimes(2);
});
it("reports checkout step changes and preserves payment activity after the cart is cleared", async () => {
  state.path = "/app/checkout"; await render();
  expect(state.track).toHaveBeenLastCalledWith("checkout", "customer", "details");
  state.hasItems = false;
  await act(async () => setShoppingStep("payment"));
  expect(state.track).toHaveBeenLastCalledWith("checkout", "customer", "payment");
});
it("excludes staff, declined analytics and confirmation pages", async () => {
  state.allowed = false; await render(); expect(state.track).not.toHaveBeenCalled(); expect(state.clear).toHaveBeenCalled();
  state.allowed = true; state.role = "admin"; await render(); expect(state.track).not.toHaveBeenCalled(); expect(state.pause).toHaveBeenCalledWith(true);
  state.role = "customer"; state.path = "/app/confirm"; await render(); expect(state.track).not.toHaveBeenCalled();
});
