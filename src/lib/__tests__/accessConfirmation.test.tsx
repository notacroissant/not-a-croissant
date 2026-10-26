// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import PortalLayout from "@/app/app/layout";
import LoginPage from "@/app/login/page";
import ConfirmPage from "@/app/app/confirm/page";
import { t } from "../i18n";
import { checkoutCartIdentity, invalidateCheckoutCart, rememberCheckoutOrder } from "../checkoutCart";
import { CONFIRM_TOKEN_WAIT_MS, CONFIRM_PAYMENT_WAIT_MS, CONFIRM_ORDER_WAIT_MS } from "../confirmationLoad";

const state = vi.hoisted(() => ({
  user: null as { uid: string } | null, pathname: "/app/orders", search: "", locale: "es" as "es" | "en",
  replace: vi.fn(), clear: vi.fn(), resetPassword: vi.fn(async () => {}),
  signInEmail: vi.fn(), signUpEmail: vi.fn(), signInGoogle: vi.fn(),
  getToken: vi.fn(async (): Promise<string | null> => null), getDoc: vi.fn(),
  lines: [{ productId: "cf", qty: 1 }],
}));
vi.mock("next/navigation", () => ({ usePathname: () => state.pathname, useSearchParams: () => new URLSearchParams(state.search), useRouter: () => ({ replace: state.replace }) }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => createElement("a", props, children) }));
vi.mock("next/image", () => ({ default: ({ priority: _priority, ...props }: React.ImgHTMLAttributes<HTMLImageElement> & { priority?: boolean }) => createElement("img", props) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ ...state, loading: false, isGuest: false }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ clear: state.clear, lines: state.lines }) }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: state.locale, t: (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t(state.locale, key, vars) }) }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({ doc: (_db: unknown, ...parts: string[]) => parts.join("/"), getDoc: (...args: unknown[]) => state.getDoc(...args) }));
vi.mock("@/components/ui/AppHeader", () => ({ default: ({ center }: { center?: React.ReactNode }) => createElement("header", null, center) }));
vi.mock("@/components/portal/TabBar", () => ({ default: () => createElement("nav", { "aria-label": "Customer navigation" }) }));
vi.mock("@/components/portal/InstalarApp", () => ({ default: () => null }));
vi.mock("@/components/portal/GuestOrderNotice", () => ({ default: () => null }));
vi.mock("@/components/portal/ZelleOrderStatus", () => ({ default: () => null }));

let host: HTMLDivElement, root: Root;
const savedOrder = (extra = {}) => ({ id: "order-123", exists: () => true, data: () => ({
  orderNum: "TEST-123", userId: "customer", items: [{ productId: "cf", qty: 1 }],
  totalCents: 3000, paymentStatus: "paid", paymentMethod: "card", fulfillment: "pickup", ...extra,
}) });
beforeEach(() => {
  vi.clearAllMocks();
  state.user = null; state.pathname = "/app/orders"; state.search = ""; state.locale = "es";
  state.lines = [{ productId: "cf", qty: 1 }];
  state.getDoc.mockReset().mockResolvedValue(savedOrder()); state.getToken.mockReset().mockResolvedValue(null); state.resetPassword.mockReset().mockResolvedValue(undefined);
  sessionStorage.clear(); localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }))));
  history.replaceState(null, "", "/");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function render(component: typeof LoginPage | typeof ConfirmPage) { await act(async () => root.render(createElement(component))); }
async function clickText(text: string) {
  const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.includes(text));
  expect(button).toBeDefined(); await act(async () => button!.click());
}

it("preserves the exact payment destination before and after login", async () => {
  state.pathname = "/app/pay";
  history.replaceState(null, "", "/app/pay?order=order-123&method=zelle");
  await act(async () => root.render(createElement(PortalLayout, { children: createElement("p", null, "Payment") })));
  const login = state.replace.mock.calls.at(-1)![0] as string;
  expect(new URL(login, location.origin).searchParams.get("next")).toBe("/app/pay?order=order-123&method=zelle");
  state.search = new URL(login, location.origin).search;
  state.user = { uid: "customer" };
  await render(LoginPage);
  expect(state.replace).toHaveBeenLastCalledWith("/app/pay?order=order-123&method=zelle");
});

it("shows both navigation placements on My orders and hides them on checkout", async () => {
  state.user = { uid: "customer" };
  await act(async () => root.render(createElement(PortalLayout, { children: createElement("p", null, "Orders") })));
  expect(host.querySelectorAll("nav")).toHaveLength(2);
  state.pathname = "/app/checkout";
  await act(async () => root.render(createElement(PortalLayout, { children: createElement("p", null, "Checkout") })));
  expect(host.querySelectorAll("nav")).toHaveLength(0);
});

it.each(["es", "en"] as const)("recovers a password in %s without losing the payment destination", async locale => {
  state.locale = locale; state.search = "next=%2Fapp%2Fpay%3Forder%3Dorder-123";
  await render(LoginPage);
  await clickText(t(locale, "login.forgotPassword"));
  expect(host.querySelector('input[type="password"]')).toBeNull();
  const input = host.querySelector<HTMLInputElement>('input[type="email"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "customer@example.test");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(state.resetPassword).toHaveBeenCalledWith("customer@example.test", locale, "/app/pay?order=order-123");
  expect(host.querySelector('[role="status"]')?.textContent).toBe(t(locale, "login.resetSent"));
  expect(state.signInEmail).not.toHaveBeenCalled();
  await clickText(t(locale, "login.backToSignIn"));
  expect(host.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe("customer@example.test");
});

it("shows a recoverable error when the password reset request fails", async () => {
  state.resetPassword.mockRejectedValueOnce({ code: "auth/network-request-failed" });
  await render(LoginPage); await clickText(t("es", "login.forgotPassword"));
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(t("es", "login.errNetwork"));
  expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
});

it.each([
  ["auth/reset-verification-required", "login.errResetVerification"],
  ["auth/reset-unavailable", "login.errResetUnavailable"],
] as const)("explains a branded reset request failure (%s)", async (code, key) => {
  state.resetPassword.mockRejectedValueOnce({ code });
  await render(LoginPage); await clickText(t("es", "login.forgotPassword"));
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(t("es", key));
  expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
  expect(host.querySelector('[role="status"]')).toBeNull();
});

it("does not confirm or clear a basket when the order identifier is missing", async () => {
  await render(ConfirmPage);
  expect(state.getDoc).not.toHaveBeenCalled(); expect(state.clear).not.toHaveBeenCalled();
  expect(host.textContent).toContain(t("es", "confirm.unavailableTitle"));
  expect(host.textContent).not.toContain(t("es", "confirm.receivedTitle2"));
});

it("keeps the basket when an order does not exist or is not readable", async () => {
  state.search = "order=order-123"; state.getDoc.mockResolvedValueOnce({ exists: () => false });
  await render(ConfirmPage);
  expect(state.clear).not.toHaveBeenCalled(); expect(host.querySelector('[role="alert"]')).not.toBeNull();
  state.search = "order=order-456"; state.getDoc.mockRejectedValueOnce(new Error("permission-denied"));
  await render(ConfirmPage);
  expect(state.clear).not.toHaveBeenCalled(); expect(host.querySelector('[role="alert"]')).not.toBeNull();
});

it("consumes the persisted checkout marker only after reading its existing order", async () => {
  state.search = "order=order-123";
  rememberCheckoutOrder("order-123", checkoutCartIdentity(state.lines));
  let finish!: (value: ReturnType<typeof savedOrder>) => void;
  state.getDoc.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await render(ConfirmPage);
  expect(state.clear).not.toHaveBeenCalled(); expect(host.textContent).toContain(t("es", "confirm.checking"));
  await act(async () => finish(savedOrder()));
  expect(state.clear).toHaveBeenCalledTimes(1); expect(host.textContent).toContain("TEST-123");
});

it("does not clear a new basket when revisiting another order", async () => {
  state.search = "order=order-123"; state.lines = [{ productId: "dl", qty: 12 }];
  await render(ConfirmPage);
  expect(state.clear).not.toHaveBeenCalled(); expect(host.textContent).toContain("TEST-123");
});

it("does not clear an identical new basket when revisiting an old order without its checkout marker", async () => {
  state.search = "order=order-123";
  await render(ConfirmPage);
  expect(state.clear).not.toHaveBeenCalled(); expect(host.textContent).toContain("TEST-123");
});

it("does not clear a rebuilt identical basket even when the old checkout had a marker", async () => {
  state.search = "order=order-123";
  const previous = checkoutCartIdentity(state.lines);
  rememberCheckoutOrder("order-123", previous);
  invalidateCheckoutCart(); // CartContext calls this even for Reorder with identical quantities.
  state.lines = [{ productId: "cf", qty: 1 }];
  await render(ConfirmPage);
  expect(state.clear).not.toHaveBeenCalled();
});

it("falls back to reading the order after a token request exceeds its deadline", async () => {
  vi.useFakeTimers(); state.search = "order=order-123";
  state.getToken.mockImplementationOnce(() => new Promise(() => {}));
  await render(ConfirmPage);
  expect(state.getDoc).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(CONFIRM_TOKEN_WAIT_MS); });
  expect(state.getDoc).toHaveBeenCalledTimes(1); expect(host.textContent).toContain("TEST-123");
  expect(fetch).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
});

it("aborts a stalled payment verification and continues to a bounded order read", async () => {
  vi.useFakeTimers(); state.search = "order=order-123"; state.getToken.mockResolvedValue("test-token");
  vi.mocked(fetch).mockImplementationOnce(() => new Promise(() => {}));
  await render(ConfirmPage);
  const signal = vi.mocked(fetch).mock.calls[0][1]!.signal!;
  expect(signal.aborted).toBe(false); expect(state.getDoc).not.toHaveBeenCalled();
  await act(async () => { await vi.advanceTimersByTimeAsync(CONFIRM_PAYMENT_WAIT_MS); });
  expect(signal.aborted).toBe(true); expect(host.textContent).toContain("TEST-123"); expect(vi.getTimerCount()).toBe(0);
});

it("times out a stalled Firestore read, ignores its late response and successfully retries", async () => {
  vi.useFakeTimers(); state.search = "order=order-123";
  rememberCheckoutOrder("order-123", checkoutCartIdentity(state.lines));
  let finish!: (value: ReturnType<typeof savedOrder>) => void;
  state.getDoc.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await render(ConfirmPage);
  await act(async () => { await vi.advanceTimersByTimeAsync(CONFIRM_ORDER_WAIT_MS); });
  expect(host.textContent).toContain(t("es", "confirm.unavailableTitle")); expect(state.clear).not.toHaveBeenCalled();
  await act(async () => finish(savedOrder()));
  expect(host.textContent).toContain(t("es", "confirm.unavailableTitle")); expect(state.clear).not.toHaveBeenCalled();
  await clickText(t("es", "confirm.retry"));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(host.textContent).toContain("TEST-123"); expect(state.clear).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
});

it("cancels the previous request on navigation and ignores its late completion", async () => {
  vi.useFakeTimers(); state.search = "order=order-123"; state.getToken.mockResolvedValue("test-token");
  let finish!: (value: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await render(ConfirmPage);
  const firstSignal = vi.mocked(fetch).mock.calls[0][1]!.signal!;
  state.search = "order=order-456";
  state.getDoc.mockResolvedValueOnce({ ...savedOrder({ orderNum: "TEST-456" }), id: "order-456" });
  await render(ConfirmPage);
  expect(firstSignal.aborted).toBe(true); expect(host.textContent).toContain("TEST-456");
  await act(async () => finish(new Response("{}")));
  expect(state.getDoc).toHaveBeenCalledTimes(1); expect(host.textContent).not.toContain("TEST-123"); expect(vi.getTimerCount()).toBe(0);
});

it("shows a closed order without a success confirmation or clearing the basket", async () => {
  state.search = "order=order-123"; state.getDoc.mockResolvedValueOnce(savedOrder({ cancelledAt: Date.now() }));
  await render(ConfirmPage);
  expect(state.clear).not.toHaveBeenCalled(); expect(host.textContent).toContain(t("es", "confirm.cancelledTitle"));
});


it.each(["es", "en"] as const)("distinguishes a pending Zelle payment from a received receipt in %s", async locale => {
  state.locale = locale; state.search = "order=order-123";
  state.getDoc.mockResolvedValue(savedOrder({ paymentStatus: "pending", paymentMethod: "zelle", zelleProofUrl: null }));
  await render(ConfirmPage);
  expect(host.textContent).toContain(t(locale, "confirm.chipZellePending"));
  expect(host.textContent).not.toContain(t(locale, "confirm.chipZelle"));
  await act(async () => root.unmount()); root = createRoot(host);
  state.getDoc.mockResolvedValue(savedOrder({ paymentStatus: "pending", paymentMethod: "zelle", zelleProofUrl: "/receipt" }));
  await render(ConfirmPage);
  expect(host.textContent).toContain(t(locale, "confirm.chipZelle"));
  expect(host.textContent).not.toContain(t(locale, "confirm.chipZellePending"));
});

it.each(["es", "en"] as const)("shows a paid summary without promoting a preferred date to confirmed (%s)", async locale => {
  state.locale = locale;
  state.search = "order=order-123";
  state.getDoc.mockResolvedValue(savedOrder({ pickupDate: "2026-10-28" }));
  await render(ConfirmPage);
  expect(host.querySelector("h1")?.textContent).toBe(t(locale, "confirm.design.thanks"));
  expect(host.textContent).toContain("TEST-123");
  expect(host.textContent).toContain("$30.00");
  expect(host.textContent).toContain(t(locale, "confirm.design.dateNote"));
  expect(host.querySelector("time")?.getAttribute("datetime")).toBe("2026-10-28");
  expect(host.textContent).not.toContain(t(locale, "confirm.dateConfirmedLabel"));
  expect(host.querySelector('a[href="/app/orders"]')).not.toBeNull();
  expect(host.querySelector('a[href^="/app/pay"]')).toBeNull();
});
