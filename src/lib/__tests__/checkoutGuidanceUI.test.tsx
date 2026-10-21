// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { t } from "../i18n";
import { publicStoreConfig } from "../storeConfig";
import CheckoutPage from "@/app/app/checkout/page";

const m = vi.hoisted(() => ({
  locale: "es" as "es" | "en", fulfillment: "delivery", pathname: "/app/checkout",
  member: true, clear: vi.fn(), push: vi.fn(), replace: vi.fn(), token: vi.fn(async () => "member-token"),
  setDate: vi.fn(), setFulfillment: vi.fn(), beginGuest: vi.fn(async () => "guest-token"),
}));
vi.mock("next/navigation", () => ({ usePathname: () => m.pathname, useRouter: () => ({ push: m.push, replace: m.replace }) }));
vi.mock("next/dynamic", () => ({ default: () => () => createElement("div", null, "Payment") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({
  user: m.member ? { uid: "customer-one", email: "customer@example.com" } : null,
  profile: m.member ? { uid: "customer-one", name: "Customer", phone: "2125550100" } : null,
  isGuest: false, loading: false, getToken: m.token, beginGuest: m.beginGuest,
}) }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: m.locale, t: (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t(m.locale, key, vars) }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({
  lines: [{ productId: "classic", name: "Clásicas", unit: "dozen", qty: 2, lineTotalCents: 6000 }], totalCents: 6000, hasItems: true,
  clear: m.clear, catalog: [{ id: "classic", dozenFactor: 1 }], preferredDate: "2099-09-19", setPreferredDate: m.setDate,
  fulfillment: m.fulfillment, setFulfillment: m.setFulfillment, timeSlot: "morning", setTimeSlot: vi.fn(),
}) }));
vi.mock("@/lib/maps", () => ({ mapsEnabled: () => false, ensureMaps: vi.fn() }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => ({ ...publicStoreConfig(), preordersOpen: true, loading: false, error: false }) }));
vi.mock("@/components/useAgenda", () => ({ useAgenda: () => ({ dias: [] }), avisoDeFecha: () => null, primerosLibres: () => [] }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({ collection: (_db: unknown, name: string) => name, doc: (_db: unknown, ...parts: string[]) => parts.join("/"), query: (ref: unknown) => ref, where: vi.fn(), getDocs: async () => ({ forEach: () => {} }), updateDoc: async () => {} }));
vi.mock("@/components/portal/QuickOrderProducts", () => ({ default: () => createElement("div", null, "Products") }));
vi.mock("@/components/portal/useZelleUpload", () => ({ useZelleUpload: () => vi.fn() }));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  m.locale = "es"; m.fulfillment = "delivery"; m.pathname = "/app/checkout"; m.member = true;
  vi.clearAllMocks(); sessionStorage.clear(); localStorage.clear();
  window.history.replaceState(null, "", "/app/checkout");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("crypto", { randomUUID, subtle: { digest: async (_algorithm: string, data: Uint8Array) => createHash("sha256").update(data).digest() } });
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Unexpected network request"); }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const submit = () => host.querySelector<HTMLButtonElement>(".quick-dock-action button")!;
async function fill(field: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(`[data-checkout-field="${field}"]`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const addressError = "Google ubica esa dirección por aproximación, no en un portal concreto.";

it.each(["es", "en"] as const)("connects a server address rejection to the field and same checkout without another POST (%s)", async locale => {
  m.locale = locale;
  vi.mocked(fetch).mockImplementation(async (url) => {
    if (url !== "/api/orders") throw new Error("Unexpected endpoint");
    return new Response(JSON.stringify({ error: addressError }), { status: 400 });
  });
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill("street", "123 Main St"); await fill("zip", "10001");
  await act(async () => submit().click());
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(host.querySelector("#checkout-address-error")?.textContent).toContain(locale === "es" ? "Encontramos la zona" : "We found the area");
  const street = host.querySelector<HTMLInputElement>('[data-checkout-field="street"]')!;
  expect(document.activeElement).toBe(street);
  expect(street.getAttribute("aria-invalid")).toBe("true");
  expect(street.getAttribute("aria-describedby")).toBe("checkout-address-error");
  expect(submit().textContent).toBe(locale === "es" ? "Revisar dirección" : "Review address");
  await act(async () => { submit().click(); submit().click(); });
  expect(fetch).toHaveBeenCalledTimes(1); expect(m.clear).not.toHaveBeenCalled();
  expect(street.value).toBe("123 Main St");
  expect(host.querySelector<HTMLInputElement>('[data-checkout-field="phone"]')!.value).toBe("2125550100");
  await fill("street", "125 Main St");
  expect(host.querySelector("#checkout-address-error")).toBeNull();
  expect(street.getAttribute("aria-invalid")).toBe("false");
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ orderId: "accepted-order", orderNum: "TEST-1", totalCents: 6500, requiresPayment: false })));
  await act(async () => submit().click());
  expect(fetch).toHaveBeenCalledTimes(2);
  const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  const second = JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body));
  expect(second.address.line1).toBe("125 Main St"); expect(second.items).toEqual(first.items);
  expect(second.smsConsent).toBe(false); expect(second.whatsappConsent).toBe(false);
  expect(m.push).toHaveBeenCalledWith("/app/confirm?order=accepted-order");
  expect(window.location.search).toBe("?resumeOrder=accepted-order");
});

it("does not apply a late address failure to text edited while the request was in flight", async () => {
  let finish!: (response: Response) => void;
  vi.mocked(fetch).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill("street", "123 Main St"); await fill("zip", "10001");
  await act(async () => submit().click());
  await fill("street", "125 Main St");
  await act(async () => finish(new Response(JSON.stringify({ error: addressError }), { status: 400 })));
  expect(host.querySelector("#checkout-address-error")).toBeNull();
  expect(submit().textContent).not.toBe("Revisar dirección");
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("keeps retryable failures on the existing retry path instead of treating them as field errors", async () => {
  vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ error: addressError, retryable: true }), { status: 503 }));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill("street", "123 Main St"); await fill("zip", "10001");
  await act(async () => submit().click());
  expect(host.querySelector("#checkout-address-error")).toBeNull();
  await act(async () => submit().click());
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body)).requestId).toBe(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body)).requestId);
});

it("groups optional channels, keeps explicit consent, and preserves the SMS review deep link", async () => {
  window.history.replaceState(null, "", "/app/order#sms-consent"); m.pathname = "/app/order";
  await act(async () => root.render(createElement(CheckoutPage)));
  const sms = host.querySelector<HTMLInputElement>('input[name="smsConsent"]')!;
  const whatsapp = host.querySelector<HTMLInputElement>('input[name="whatsappConsent"]')!;
  expect(sms.checked).toBe(false); expect(whatsapp.checked).toBe(false);
  expect(sms.closest("details")).toBe(whatsapp.closest("details"));
  expect(sms.closest("details")?.open).toBe(true);
  expect(host.textContent).toContain("Correo incluido");
  expect(host.textContent).toContain("STOP"); expect(host.textContent).toContain("HELP");
  await act(async () => whatsapp.click()); expect(whatsapp.checked).toBe(true); expect(sms.checked).toBe(false);
  await act(async () => sms.click()); expect(sms.checked).toBe(true); expect(whatsapp.checked).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps required field guidance distinct from optional channels and does not create a guest session early", async () => {
  m.member = false;
  await act(async () => root.render(createElement(CheckoutPage)));
  await act(async () => submit().click());
  const name = host.querySelector<HTMLInputElement>('[data-checkout-field="name"]')!;
  expect(document.activeElement).toBe(name);
  expect(name.getAttribute("aria-describedby")).toBe("checkout-name-error");
  expect(host.querySelector(".quick-notice-required")?.textContent).toContain("Falta completar");
  expect(host.querySelector(".quick-updates")?.textContent).toContain("Opcional");
  expect(host.querySelector<HTMLInputElement>('input[name="smsConsent"]')!.checked).toBe(false);
  expect(fetch).not.toHaveBeenCalled(); expect(m.beginGuest).not.toHaveBeenCalled();
});
