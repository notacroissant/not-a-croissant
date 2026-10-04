// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { t } from "../i18n";
import { publicStoreConfig } from "../storeConfig";
import CheckoutPage from "@/app/app/checkout/page";
import GuestOrderNotice from "@/components/portal/GuestOrderNotice";
import GuestAccessPage from "@/app/guest/page";

const mocks = vi.hoisted(() => ({
  guest: false,
  pathname: "/app/checkout",
  beginGuest: vi.fn(async () => "guest-id-token"), getToken: vi.fn(async () => null),
  openGuest: vi.fn(async () => {}), logout: vi.fn(async () => {}), push: vi.fn(), replace: vi.fn(), clear: vi.fn(),
}));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname, useRouter: () => ({ push: mocks.push, replace: mocks.replace }) }));
vi.mock("next/dynamic", () => ({ default: () => ({ clientSecret }: { clientSecret: string }) => createElement("div", { "data-payment": clientSecret }, "Stripe payment") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: mocks.guest ? { getIdToken: async () => "guest-id-token" } : null, profile: mocks.guest ? { guestContactEmail: "guest@example.com" } : null, isGuest: mocks.guest, ...mocks }) }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: "es", t: (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t("es", key, vars) }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ lines: [{ productId: "classic", name: "Clásicas", unit: "docena", qty: 1, lineTotalCents: 3000 }], totalCents: 3000, hasItems: true, clear: mocks.clear, catalog: [{ id: "classic", dozenFactor: 1 }], preferredDate: "2099-09-19", setPreferredDate: vi.fn(), fulfillment: "pickup", setFulfillment: vi.fn(), timeSlot: "morning", setTimeSlot: vi.fn() }) }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => ({ ...publicStoreConfig(), preordersOpen: true, loading: false, error: false }) }));
vi.mock("@/components/useAgenda", () => ({ useAgenda: () => ({ dias: [] }), avisoDeFecha: () => null, primerosLibres: () => [] }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("@/components/ui/Animated", () => ({ default: ({ cents }: { cents: number }) => createElement("span", null, cents) }));
vi.mock("@/components/portal/QuickOrderProducts", () => ({ default: () => createElement("div", null, "Products") }));
vi.mock("@/components/portal/useZelleUpload", () => ({ useZelleUpload: () => vi.fn() }));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  mocks.guest = false;
  mocks.pathname = "/app/checkout";
  vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ orderId: "guest-order", orderNum: "TEST-1", requiresPayment: true, clientSecret: "test-client-secret" }))));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function fill(selector: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const submit = () => host.querySelector<HTMLButtonElement>("button.btn-terracotta")!;

it("lets a customer without an account reach card payment with a private guest session", async () => {
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(submit().disabled).toBe(true);
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  expect(submit().disabled).toBe(false);
  expect(host.querySelector<HTMLInputElement>('input[name="smsConsent"]')?.checked).toBe(false);
  expect(host.querySelector('a[href="/privacy#sms"]')).not.toBeNull();
  expect(host.querySelector('a[href="/terms#sms"]')).not.toBeNull();
  await act(async () => submit().click());
  expect(mocks.beginGuest).toHaveBeenCalledWith({ name: "Guest customer", email: "guest@example.com", phone: "2125551234", locale: "es" });
  expect(fetch).toHaveBeenCalledWith("/api/orders", expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer guest-id-token" }) }));
  expect(host.querySelector('[data-payment="test-client-secret"]')).not.toBeNull();
  expect(mocks.push).not.toHaveBeenCalled();
});

it("keeps the form and explains an order failure instead of advancing to payment", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: "Ese día ya está completo." }), { status: 409 }));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  await act(async () => submit().click());
  expect(host.textContent).toContain("Ese día ya está completo.");
  expect(submit().disabled).toBe(false);
  expect(host.querySelector('[data-payment]')).toBeNull();
});

it("keeps the recovery secret out of the address bar and exchanges it only after a click", async () => {
  const token = "a".repeat(43);
  window.history.replaceState(null, "", `/guest#${token}`);
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ orderId: "guest-order", customToken: "custom-token" })));
  await act(async () => root.render(createElement(StrictMode, null, createElement(GuestAccessPage))));
  expect(window.location.hash).toBe("");
  expect(fetch).not.toHaveBeenCalled();
  const button = host.querySelector<HTMLButtonElement>("button")!;
  expect(button.disabled).toBe(false);
  await act(async () => button.click());
  expect(fetch).toHaveBeenCalledWith("/api/guest/access", expect.objectContaining({ body: JSON.stringify({ token }) }));
  expect(mocks.openGuest).toHaveBeenCalledWith("custom-token");
  expect(mocks.replace).toHaveBeenCalledWith("/app/orders?order=guest-order");
});

it("creates a Zelle-only link order as a guest without exposing card payment", async () => {
  mocks.pathname = "/app/order";
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ orderId: "link-order", orderNum: "TEST-LINK", requiresPayment: false, clientSecret: null })));
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(host.textContent).not.toContain("Stripe");
  expect(submit().textContent).toContain("Continuar con mis datos");
  await act(async () => submit().click());
  expect(fetch).not.toHaveBeenCalled();
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  const edit = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent?.includes("Editar productos"))!;
  await act(async () => edit.click());
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => submit().click());
  expect(host.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe("guest@example.com");
  const sms = host.querySelector<HTMLInputElement>('input[name="smsConsent"]')!;
  expect(sms.checked).toBe(false);
  expect(sms.required).toBe(false);
  await act(async () => sms.click());
  await act(async () => submit().click());
  const call = vi.mocked(fetch).mock.calls.find(c => c[0] === "/api/orders")!;
  expect(JSON.parse(String(call[1]?.body))).toMatchObject({ paymentMethod: "zelle", checkoutMode: "zelle-link", fulfillment: "pickup", smsConsent: true, smsConsentLocale: "es" });
  expect(host.querySelector('[data-payment]')).toBeNull();
  expect(host.textContent).toContain("TEST-LINK");
  expect(host.textContent).toContain("número de confirmación");
});


it("lets a guest save the order link and provides a fallback without clipboard access", async () => {
  mocks.guest = true;
  const url = "https://www.notacroissant.com/guest#" + "a".repeat(43);
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ url })));
  await act(async () => root.render(createElement(GuestOrderNotice, { orderId: "guest-order" })));
  expect(host.textContent).toContain("aunque cierres esta página");
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  expect(fetch).toHaveBeenCalledWith("/api/guest/link?orderId=guest-order", expect.objectContaining({ headers: { Authorization: "Bearer guest-id-token" } }));
  expect(host.querySelector<HTMLInputElement>('input[readonly]')?.value).toBe(url);
  expect(host.textContent).toContain("Copia el enlace que aparece abajo");
});
