// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { t } from "../i18n";
import { publicStoreConfig } from "../storeConfig";
import CheckoutPage from "@/app/app/checkout/page";
import ConfirmPage from "@/app/app/confirm/page";
import GuestOrderNotice from "@/components/portal/GuestOrderNotice";
import GuestAccessPage from "@/app/guest/page";
import { fmtCents } from "../format";
import { SMS_CONSENT_VERSION } from "../smsConsent";
import { invalidateCheckoutCart } from "../checkoutCart";
import { ContactValidationError } from "../checkoutContact";
import { zelleConfirmationSignature } from "../zelleConfirmation";
import type { Order } from "../types";
import { deliveryAreaResponse, deliveryAreaMessage } from "../deliveryArea";

const mocks = vi.hoisted(() => ({
  total: 3000, cardFeePct: 0, qty: 1, dozenFactor: 1, storeOpen: true, scheduleWarning: null as string | null,
  guest: false,
  memberId: null as string | null,
  locale: "es" as "es" | "en",
  pathname: "/app/checkout", search: "",
  getDoc: vi.fn(), upload: vi.fn(async () => {}),
  request: vi.fn<typeof fetch>(), availability: vi.fn<typeof fetch>(),
  date: "2099-09-19", fulfillment: "pickup", timeSlot: "morning" as "morning" | null, maps: false, setPreferredDate: vi.fn(), setFulfillment: vi.fn(),
  beginGuest: vi.fn(async () => "guest-id-token"), getToken: vi.fn(async (): Promise<string | null> => null),
  openGuest: vi.fn(async () => {}), logout: vi.fn(async () => {}), push: vi.fn(), replace: vi.fn(), clear: vi.fn(),
}));
vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname, useSearchParams: () => new URLSearchParams(mocks.search), useRouter: () => ({ push: mocks.push, replace: mocks.replace }) }));
vi.mock("next/dynamic", () => ({ default: () => ({ clientSecret, totalCents }: { clientSecret: string; totalCents: number }) => createElement("div", { "data-payment": clientSecret, "data-payment-total": totalCents }, "Stripe payment") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({
  user: mocks.memberId ? { uid: mocks.memberId, getIdToken: async () => "member-id-token" } : mocks.guest ? { getIdToken: async () => "guest-id-token" } : null,
  profile: mocks.memberId ? { uid: mocks.memberId, name: "Member", phone: "2125551234" } : mocks.guest ? { guestContactEmail: "guest@example.com" } : null,
  isGuest: mocks.guest, ...mocks,
}) }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: mocks.locale, t: (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t(mocks.locale, key, vars) }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ lines: [{ productId: "classic", name: "Clásicas", unit: "docena", qty: mocks.qty, lineTotalCents: mocks.total }], totalCents: mocks.total, hasItems: true, clear: mocks.clear, catalog: [{ id: "classic", dozenFactor: mocks.dozenFactor }], preferredDate: mocks.date, setPreferredDate: mocks.setPreferredDate, fulfillment: mocks.fulfillment, setFulfillment: mocks.setFulfillment, timeSlot: mocks.timeSlot, setTimeSlot: vi.fn() }) }));
vi.mock("@/lib/maps", () => ({ mapsEnabled: () => mocks.maps, ensureMaps: async () => { throw new Error("Maps SDK unavailable"); } }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => ({ ...publicStoreConfig(), cardFeePct: mocks.cardFeePct, preordersOpen: mocks.storeOpen, loading: false, error: false }) }));
vi.mock("@/components/useAgenda", () => ({ useAgenda: () => ({ dias: [] }), avisoDeFecha: () => mocks.scheduleWarning, primerosLibres: () => [] }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => name, doc: (_db: unknown, ...parts: string[]) => parts.join("/"),
  query: (ref: unknown) => ref, where: vi.fn(), getDocs: async () => ({ forEach: () => {} }), updateDoc: async () => {},
  getDoc: (...args: unknown[]) => mocks.getDoc(...args),
}));
vi.mock("@/components/ui/Animated", () => ({ default: ({ cents }: { cents: number }) => createElement("span", null, cents) }));
vi.mock("@/components/portal/QuickOrderProducts", () => ({ default: () => createElement("div", null, "Products") }));
vi.mock("@/components/portal/useZelleUpload", () => ({ useZelleUpload: () => mocks.upload }));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  window.history.replaceState(null, "", "/app/checkout");
  mocks.total = 3000; mocks.cardFeePct = 0; mocks.qty = 1; mocks.dozenFactor = 1; mocks.storeOpen = true; mocks.scheduleWarning = null;
  mocks.guest = false;
  mocks.memberId = null;
  mocks.upload.mockReset().mockResolvedValue(undefined);
  mocks.locale = "es";
  mocks.pathname = "/app/checkout";
  mocks.search = "";
  mocks.getDoc.mockReset().mockResolvedValue({ id: "guest-order", exists: () => true, data: () => ({
    orderNum: "TEST-1", items: [{ productId: "classic", qty: 1 }], totalCents: 3000,
    fulfillment: "pickup", paymentMethod: "card", paymentStatus: "paid",
  }) });
  mocks.date = "2099-09-19";
  mocks.fulfillment = "pickup";
  mocks.timeSlot = "morning";
  mocks.maps = false;
  sessionStorage.clear(); localStorage.clear();
  vi.stubGlobal("crypto", { randomUUID, subtle: { digest: async (_algorithm: string, data: Uint8Array) => createHash("sha256").update(data).digest() } });
  vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  mocks.request.mockReset().mockImplementation(async () => new Response(JSON.stringify({ orderId: "guest-order", orderNum: "TEST-1", totalCents: 3000, requiresPayment: true, clientSecret: "test-client-secret" })));
  mocks.availability.mockReset().mockImplementation(async (_url, init) => {
    const draft = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ coverage: "eligible", code: null,
      address: { line1: draft.line1, city: draft.city, zip: draft.zip, state: "NY", borough: "Manhattan", lat: 40.79, lng: -73.94 },
      formattedAddress: `${draft.line1}, ${draft.city}, NY ${draft.zip}`, message: "Llegamos a esta dirección." }));
  });
  // Exercise the real public coverage component independently of order/coupon/access responses.
  vi.stubGlobal("fetch", vi.fn((url: RequestInfo | URL, init?: RequestInit) => url === "/api/delivery/availability"
    ? mocks.availability(url, init) : mocks.request(url, init)));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
async function fill(selector: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(selector)!;
  expect(input, `Missing checkout field: ${selector}`).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const submit = () => host.querySelector<HTMLButtonElement>("button.btn-terracotta")!;

it.each(["es", "en"] as const)("lets a guest reach card payment with email updates and a logistical phone, without SMS consent (%s)", async locale => {
  mocks.locale = locale;
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(submit().disabled).toBe(false);
  await act(async () => submit().click());
  expect(document.activeElement).toBe(host.querySelector('input[autocomplete="name"]'));
  expect(mocks.beginGuest).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  expect(submit().disabled).toBe(false);
  expect(host.querySelector<HTMLInputElement>('input[name="smsConsent"]')?.checked).toBe(false);
  expect(host.querySelector<HTMLInputElement>('input[name="smsConsent"]')?.closest("details")).toBeNull();
  expect(host.querySelector('a[href="/privacy#sms"]')).not.toBeNull();
  expect(host.querySelector('a[href="/terms#sms"]')).not.toBeNull();
  expect(host.textContent).toContain(t(locale, "checkout.emailUpdates"));
  expect(host.textContent).toContain("STOP");
  expect(host.textContent).toContain("HELP");
  expect(host.querySelector<HTMLInputElement>('input[type="tel"]')?.value).toBe("2125551234");
  await act(async () => submit().click());
  expect(mocks.beginGuest).toHaveBeenCalledWith({ name: "Guest customer", email: "guest@example.com", phone: "2125551234", locale });
  expect(fetch).toHaveBeenCalledWith("/api/orders", expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer guest-id-token" }) }));
  const submitted = JSON.parse(String(vi.mocked(fetch).mock.calls.find(call => call[0] === "/api/orders")![1]?.body));
  expect(submitted.customerPhone).toBe("2125551234");
  expect(submitted).toMatchObject({ smsConsent: false, smsConsentLocale: locale, smsConsentVersion: SMS_CONSENT_VERSION });
  expect(host.querySelector('[data-payment="test-client-secret"]')).not.toBeNull();
  expect(mocks.push).not.toHaveBeenCalled();
});

it.each(["card", "zelle"])("resumes the saved %s order after reload without posting another order", async method => {
  mocks.memberId = "member-a";
  mocks.getToken.mockResolvedValue("member-id-token");
  mocks.request.mockResolvedValue(new Response(JSON.stringify({ orderId: "resume-order", orderNum: "TEST-RESUME", totalCents: 3000, requiresPayment: method === "card", clientSecret: method === "card" ? "test-client-secret" : null })));
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(host.querySelector('.quick-payment-choice[aria-pressed="true"]')?.textContent).toContain("Zelle");
  if (method === "card") await act(async () => [...host.querySelectorAll<HTMLButtonElement>(".quick-payment-choice")].find(b => b.textContent?.includes("Apple Pay"))!.click());
  await act(async () => submit().click());
  expect(window.location.search).toBe("?resumeOrder=resume-order");
  expect(window.location.href).not.toContain("secret");
  const posts = vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/orders").length;
  expect(posts).toBe(1);
  await act(async () => root.unmount()); root = createRoot(host);
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(mocks.replace).toHaveBeenCalledWith("/app/pay?order=resume-order");
  await act(async () => submit().click());
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/orders")).toHaveLength(1);
});

it("guides a guest through missing fields without starting an order or requesting SMS consent", async () => {
  mocks.fulfillment = "delivery"; mocks.qty = 2;
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(submit().disabled).toBe(true);
  for (const [field, value] of [["street", "123 Main St"], ["zip", "10029"]]) {
    await checkDelivery();
    expect(document.activeElement).toBe(host.querySelector(`[data-checkout-field="${field}"]`));
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.beginGuest).not.toHaveBeenCalled();
    await fill(`[data-checkout-field="${field}"]`, value);
  }
  await checkDelivery();
  expect(host.querySelector('[data-coverage="eligible"]')).not.toBeNull();
  expect(mocks.availability).toHaveBeenCalledTimes(1);
  expect(mocks.beginGuest).not.toHaveBeenCalled();
  for (const [field, value] of [["name", "Guest customer"], ["email", "guest@example.com"], ["phone", "2125551234"]]) {
    await act(async () => submit().click());
    expect(document.activeElement).toBe(host.querySelector(`[data-checkout-field="${field}"]`));
    expect(mocks.request).not.toHaveBeenCalled();
    expect(mocks.beginGuest).not.toHaveBeenCalled();
    await fill(`[data-checkout-field="${field}"]`, value);
  }
  expect(submit().textContent).toBe(t("es", "checkout.reserveOrder"));
  expect(submit().disabled).toBe(false);
  expect(host.querySelectorAll('input[type="tel"]')).toHaveLength(1);
  expect(host.querySelector<HTMLInputElement>('input[name="smsConsent"]')?.checked).toBe(false);
});

it("keeps a valid checkout receipt after cancel or an invalid replacement and sends it only once", async () => {
  const createURL = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
  const revokeURL = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:checkout-proof") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  try {
    mocks.pathname = "/app/order";
    mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ orderId: "guest-order", orderNum: "TEST-1", totalCents: 3000, requiresPayment: false })));
    await act(async () => root.render(createElement(CheckoutPage)));
    await act(async () => submit().click());
    await fill('input[autocomplete="name"]', "Guest customer");
    await fill('input[type="email"]', "guest@example.com");
    await fill('input[type="tel"]', "2125551234");
    await act(async () => submit().click());
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    const choose = async (files: File[]) => {
      Object.defineProperty(input, "files", { configurable: true, value: files });
      await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
    };
    expect(submit().disabled).toBe(false);
    expect(submit().textContent).toContain("Elegir foto del comprobante");
    expect(host.textContent).toContain("el pago NO está confirmado");
    expect(host.querySelector<HTMLInputElement>('section[aria-label="Datos para la transferencia Zelle"] input[readonly]')?.value).toBe(publicStoreConfig().zelleRecipient);
    const file = new File(["synthetic receipt"], "receipt.jpg", { type: "image/jpeg" });
    await choose([file]); await choose([]);
    await choose([new File(["invalid"], "video.mp4", { type: "video/mp4" })]);
    expect(host.querySelector('img[src="blob:checkout-proof"]')).not.toBeNull();
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(t("es", "checkout.zelleImageOnly"));
    expect(submit().disabled).toBe(false);
    expect(submit().textContent).toContain(t("es", "common.sendProof"));
    expect(mocks.upload).not.toHaveBeenCalled();
    let finish!: () => void;
    mocks.upload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => { submit().click(); submit().click(); });
    expect(mocks.upload).toHaveBeenCalledExactlyOnceWith("guest-order", file);
    expect(submit().disabled).toBe(true); expect(input.disabled).toBe(true);
    expect(mocks.push).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(mocks.push).toHaveBeenCalledExactlyOnceWith("/app/confirm?order=guest-order");
  } finally {
    await act(async () => root.unmount()); root = createRoot(host);
    if (createURL) Object.defineProperty(URL, "createObjectURL", createURL); else Reflect.deleteProperty(URL, "createObjectURL");
    if (revokeURL) Object.defineProperty(URL, "revokeObjectURL", revokeURL); else Reflect.deleteProperty(URL, "revokeObjectURL");
  }
});

it("clears the checkout cart once after a Stripe return reload, then preserves an identical cart on an old confirmation", async () => {
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  await act(async () => submit().click());
  expect(host.querySelector('[data-payment]')).not.toBeNull();
  expect(mocks.clear).not.toHaveBeenCalled();
  // The browser leaves for Stripe before onSuccess. The return starts a new
  // React tree with the same browser storage and the unchanged basket.
  await act(async () => root.unmount()); root = createRoot(host);
  mocks.pathname = "/app/confirm"; mocks.search = "order=guest-order";
  await act(async () => root.render(createElement(ConfirmPage)));
  expect(host.textContent).toContain("TEST-1"); expect(mocks.clear).toHaveBeenCalledTimes(1);
  await act(async () => root.unmount()); root = createRoot(host);
  await act(async () => root.render(createElement(ConfirmPage)));
  expect(host.textContent).toContain("TEST-1"); expect(mocks.clear).toHaveBeenCalledTimes(1);
});

it("keeps the form and explains an order failure instead of advancing to payment", async () => {
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Ese día ya está completo." }), { status: 409 }));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  await act(async () => submit().click());
  expect(host.textContent).toContain("Ese día ya está completo.");
  expect(submit().disabled).toBe(false);
  expect(host.querySelector('[data-payment]')).toBeNull();
});

it("reuses the request ID after a lost response and a page refresh", async () => {
  mocks.request.mockRejectedValueOnce(new TypeError("Network error"));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  await act(async () => submit().click());
  const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  expect(first.requestId).toMatch(/^[a-f0-9-]{36}$/);
  expect(sessionStorage.getItem("nac_checkout_attempt_v1")).not.toContain("2125551234");
  await act(async () => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  await act(async () => submit().click());
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body)).requestId).toBe(first.requestId);
});

it("starts a new attempt after a definite rejection while keeping the form", async () => {
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Try another date" }), { status: 409 }));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  await act(async () => submit().click());
  await act(async () => submit().click());
  const requests = vi.mocked(fetch).mock.calls.map(call => JSON.parse(String(call[1]?.body)));
  expect(requests[0].requestId).not.toBe(requests[1].requestId);
});

it("keeps the request ID when the server asks to retry an uncertain result", async () => {
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Please retry", retryable: true }), { status: 503 }));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  await act(async () => { submit().click(); submit().click(); });
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => submit().click());
  const requests = vi.mocked(fetch).mock.calls.map(call => JSON.parse(String(call[1]?.body)));
  expect(requests[0].requestId).toBe(requests[1].requestId);
  expect(sessionStorage.getItem("nac_checkout_attempt_v1")).toBeNull();
});

it("offers product editing from standard checkout without losing contact details or card payment", async () => {
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(host.querySelector('[aria-current="step"]')?.textContent).toContain("Tus datos");
  await fill('input[type="email"]', "guest@example.com");
  const edit = Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(b => b.textContent?.includes("Editar productos"))!;
  await act(async () => edit.click());
  expect(host.querySelector('[aria-current="step"]')?.textContent).toContain("Elige");
  await act(async () => submit().click());
  expect(host.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe("guest@example.com");
  expect(host.querySelector('.quick-payment-choice[aria-pressed="true"]')?.textContent).toContain("Zelle");
  expect(fetch).not.toHaveBeenCalled();
});

it("preserves an invalid date when switching fulfillment instead of silently selecting another", async () => {
  mocks.date = "2099-09-21"; // Monday
  await act(async () => root.render(createElement(CheckoutPage)));
  const delivery = host.querySelectorAll<HTMLButtonElement>(".nac-seg-item")[1];
  await act(async () => delivery.click());
  expect(mocks.setPreferredDate).not.toHaveBeenCalled();
  expect(mocks.setFulfillment).toHaveBeenCalledWith("delivery");
});

it("preserves a valid explicit delivery date when changing fulfillment", async () => {
  mocks.date = "2099-09-19"; // Saturday
  await act(async () => root.render(createElement(CheckoutPage)));
  await act(async () => host.querySelectorAll<HTMLButtonElement>(".nac-seg-item")[1].click());
  expect(mocks.setPreferredDate).not.toHaveBeenCalled();
});

async function checkDelivery() {
  const card = host.querySelector('[data-checkout-field="street"]')!.closest('[aria-labelledby]')!;
  const check = card.querySelector<HTMLButtonElement>('button')!;
  expect(check).not.toBeNull();
  await act(async () => check.click());
}

async function fillDeliveryAddress() {
  await fill('[data-checkout-field="street"]', "123 Main St");
  await fill('[data-checkout-field="city"]', "New York");
  await fill('[data-checkout-field="zip"]', "10029");
}

async function fillManualDelivery() {
  await fillDeliveryAddress();
  await checkDelivery();
  expect(host.querySelector('[data-coverage="eligible"]')).not.toBeNull();
  await fill('[data-checkout-field="name"]', "Guest customer");
  await fill('[data-checkout-field="email"]', "guest@example.com");
  await fill('[data-checkout-field="phone"]', "2125551234");
}

it("lets a guest submit a manual delivery address for server validation when Maps autocomplete is unavailable", async () => {
  mocks.fulfillment = "delivery";
  mocks.maps = true;
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ orderId: "delivery-order", orderNum: "DEL-1", totalCents: 3500, requiresPayment: false })));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fillManualDelivery();
  expect(submit().disabled).toBe(false);
  expect(mocks.beginGuest).not.toHaveBeenCalled();
  expect(vi.mocked(fetch).mock.calls[0]).toEqual(["/api/delivery/availability", expect.objectContaining({
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ line1: "123 Main St", city: "New York", zip: "10029", locale: "es" }),
  })]);
  await act(async () => submit().click());
  const body = JSON.parse(String(vi.mocked(fetch).mock.calls.find(([url]) => url === "/api/orders")![1]?.body));
  expect(body).toMatchObject({ fulfillment: "delivery", customerPhone: "2125551234", address: { line1: "123 Main St", zip: "10029", lat: 40.79, lng: -73.94 } });
  expect(body).toMatchObject({ smsConsent: false, smsConsentLocale: "es", smsConsentVersion: SMS_CONSENT_VERSION });
  expect(mocks.beginGuest).toHaveBeenCalledTimes(1);
  expect(mocks.push).toHaveBeenCalledWith("/app/confirm?order=delivery-order");
  expect(host.querySelector('[data-payment]')).toBeNull();
});

it("keeps an invalid manual delivery address on the form when server validation rejects it", async () => {
  mocks.fulfillment = "delivery";
  mocks.maps = true;
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ error: "No pudimos confirmar esa dirección." }), { status: 400 }));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fillManualDelivery();
  await act(async () => submit().click());
  expect(host.querySelector('#checkout-address-error')?.textContent).toContain("Revisa el número del edificio");
  expect(document.activeElement).toBe(host.querySelector('[data-checkout-field="street"]'));
  expect(document.activeElement?.getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement?.getAttribute("aria-describedby")?.split(/\s+/)).toContain("checkout-address-error");
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.clear).not.toHaveBeenCalled();
  expect(submit().disabled).toBe(false);
});

it.each(["es", "en"] as const)("explains borough coverage before authentication without losing the cart or address (%s)", async locale => {
  mocks.locale = locale; mocks.fulfillment = "delivery";
  mocks.availability.mockResolvedValueOnce(new Response(JSON.stringify({ coverage: "outside", code: "DELIVERY_OUTSIDE_AREA",
    address: null, formattedAddress: null, message: deliveryAreaMessage("DELIVERY_OUTSIDE_AREA", locale) })));
  await act(async () => root.render(createElement(CheckoutPage))); await fillDeliveryAddress();
  await fill('[data-checkout-field="city"]', "Queens");
  await fill('[data-checkout-field="zip"]', "11385");
  await checkDelivery();
  expect(host.querySelector('[data-coverage="outside"]')?.textContent).toContain(deliveryAreaMessage("DELIVERY_OUTSIDE_AREA", locale));
  expect(host.querySelector<HTMLInputElement>('[data-checkout-field="city"]')?.value).toBe("Queens");
  expect(submit().disabled).toBe(true);
  await act(async () => submit().click());
  expect(mocks.clear).not.toHaveBeenCalled(); expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.beginGuest).not.toHaveBeenCalled(); expect(mocks.getToken).not.toHaveBeenCalled();
  expect(mocks.request).not.toHaveBeenCalled();
  await fill('[data-checkout-field="city"]', "Manhattan");
  expect(host.querySelector('[data-coverage="outside"]')).toBeNull();
  expect(submit().disabled).toBe(true);
});

it("lets an anonymous customer retry an unverified coverage check before providing contact details", async () => {
  mocks.locale = "en"; mocks.fulfillment = "delivery";
  mocks.availability.mockResolvedValueOnce(new Response(JSON.stringify({ coverage: "unverified", code: "DELIVERY_AREA_UNVERIFIED",
    address: null, formattedAddress: null, message: deliveryAreaMessage("DELIVERY_AREA_UNVERIFIED", "en") }), { status: 503 }));
  await act(async () => root.render(createElement(CheckoutPage))); await fillDeliveryAddress();
  await checkDelivery();
  expect(host.querySelector('[data-coverage="unverified"]')?.textContent).toContain(deliveryAreaMessage("DELIVERY_AREA_UNVERIFIED", "en"));
  expect(submit().disabled).toBe(true);
  expect(sessionStorage.getItem("nac_checkout_attempt_v1")).toBeNull();
  expect(mocks.beginGuest).not.toHaveBeenCalled(); expect(mocks.getToken).not.toHaveBeenCalled();
  expect(mocks.request).not.toHaveBeenCalled();
  await checkDelivery();
  expect(mocks.availability).toHaveBeenCalledTimes(2);
  expect(host.querySelector('[data-coverage="eligible"]')).not.toBeNull();
  expect(mocks.beginGuest).not.toHaveBeenCalled(); expect(mocks.request).not.toHaveBeenCalled();
});

it("allows a new check after an unavailable geocoder without replaying the rejected attempt forever", async () => {
  mocks.locale = "en"; mocks.fulfillment = "delivery";
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify(deliveryAreaResponse("DELIVERY_AREA_UNVERIFIED")), { status: 503 }));
  await act(async () => root.render(createElement(CheckoutPage))); await fillManualDelivery();
  await act(async () => submit().click());
  expect(host.textContent).toContain(deliveryAreaMessage("DELIVERY_AREA_UNVERIFIED", "en"));
  expect(mocks.clear).not.toHaveBeenCalled(); expect(mocks.push).not.toHaveBeenCalled();
  await act(async () => submit().click());
  const requests = vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/orders").map(([, init]) => JSON.parse(String(init?.body)));
  expect(requests).toHaveLength(2); expect(requests[1].requestId).not.toBe(requests[0].requestId);
});

it("keeps a rebuilt identical basket when an earlier delivery reservation responds late", async () => {
  mocks.fulfillment = "delivery";
  let finish!: (response: Response) => void;
  mocks.request.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fillManualDelivery();
  await act(async () => submit().click());
  invalidateCheckoutCart(); // A cart action in another tab creates a new revision.
  await act(async () => finish(new Response(JSON.stringify({ orderId: "delivery-order", totalCents: 3500, requiresPayment: false }))));
  expect(mocks.push).toHaveBeenCalledWith("/app/confirm?order=delivery-order");
  expect(mocks.clear).not.toHaveBeenCalled();
});

it("keeps the basket and allows retry when a successful order response lacks a valid identifier", async () => {
  mocks.fulfillment = "delivery";
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ totalCents: 3500, requiresPayment: false })));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fillManualDelivery();
  await act(async () => submit().click());
  expect(mocks.clear).not.toHaveBeenCalled(); expect(mocks.push).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(t("es", "checkout.createError"));
  expect(submit().disabled).toBe(false);
});

const guestTracking = { verified: false, canVerify: true, tracking: { orderNum: "NOT-123", status: 0, fulfillment: "pickup", cancelled: false } };
it.each(["en", "es"] as const)("opens only tracking and keeps the link private in StrictMode (%s)", async locale => {
  mocks.locale = locale;
  const token = "a".repeat(43);
  window.history.replaceState(null, "", `/guest?lang=${locale}#${token}`);
  mocks.request.mockImplementation(async () => new Response(JSON.stringify(guestTracking)));
  await act(async () => root.render(createElement(StrictMode, null, createElement(GuestAccessPage))));
  expect(window.location.hash).toBe("");
  expect(window.location.search).toBe(`?lang=${locale}`);
  expect(fetch).toHaveBeenCalledWith("/api/guest/access", expect.objectContaining({ body: JSON.stringify({ action: "read", token }) }));
  expect(host.textContent).toContain("NOT-123");
  expect(host.textContent).toContain(locale === "en" ? "Verify your email" : "Verifica tu correo");
  expect(mocks.openGuest).not.toHaveBeenCalled();
  expect(mocks.replace).not.toHaveBeenCalled();
});

it.each(["es", "en"] as const)("localizes checkout rejections without exposing provider details (%s)", async locale => {
  mocks.locale = locale;
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Ese día ya está completo. Prueba con otro.", detail: "provider-internal-detail" }), { status: 409 }));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  await act(async () => submit().click());
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(locale === "en" ? "That date is fully booked. Please choose another day." : "Ese día ya está completo. Prueba con otro.");
  expect(host.textContent).not.toContain("provider-internal-detail");
  expect(mocks.clear).not.toHaveBeenCalled();
  expect(mocks.push).not.toHaveBeenCalled();
});

it("opens an admin's order link through the existing session", async () => {
  mocks.memberId = "admin";
  mocks.getToken.mockResolvedValueOnce("admin-id-token");
  window.history.replaceState(null, "", `/guest#${"b".repeat(43)}`);
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify(guestTracking)));
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ destination: "/app/admin?s=pedidos&q=NOT-123" })));
  await act(async () => root.render(createElement(GuestAccessPage)));
  const open = [...host.querySelectorAll("button")].find(button => button.textContent === "Abrir con mi sesión")!;
  await act(async () => open.click());
  expect(mocks.replace).toHaveBeenCalledWith("/app/admin?s=pedidos&q=NOT-123");
  expect(mocks.openGuest).not.toHaveBeenCalled();
  expect(mocks.logout).not.toHaveBeenCalled();
});

it("keeps an unrelated session intact when the user tries to manage a guest order", async () => {
  mocks.memberId = "another-account";
  mocks.getToken.mockResolvedValueOnce("other-id-token");
  window.history.replaceState(null, "", `/guest#${"c".repeat(43)}`);
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify(guestTracking)));
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ code: "ACCOUNT_MISMATCH" }), { status: 403 }));
  await act(async () => root.render(createElement(GuestAccessPage)));
  const open = [...host.querySelectorAll("button")].find(button => button.textContent === "Abrir con mi sesión")!;
  await act(async () => open.click());
  expect(mocks.openGuest).not.toHaveBeenCalled();
  expect(mocks.logout).not.toHaveBeenCalled();
  expect(host.textContent).toContain("inicia sesión con el correo del pedido");
});

it("creates a Zelle-only link order as a guest without exposing card payment", async () => {
  mocks.pathname = "/app/order";
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ orderId: "link-order", orderNum: "TEST-LINK", totalCents: 3000, requiresPayment: false, clientSecret: null })));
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
  expect(host.querySelector<HTMLInputElement>('input[name="smsConsent"]')?.checked).toBe(false);
  expect(host.textContent).toContain(t("es", "checkout.emailUpdates"));
  await act(async () => submit().click());
  const call = vi.mocked(fetch).mock.calls.find(c => c[0] === "/api/orders")!;
  const body = JSON.parse(String(call[1]?.body));
  expect(body).toMatchObject({ paymentMethod: "zelle", checkoutMode: "zelle-link", fulfillment: "pickup", customerPhone: "2125551234" });
  expect(body).toMatchObject({ smsConsent: false, smsConsentLocale: "es", smsConsentVersion: SMS_CONSENT_VERSION });
  expect(host.querySelector('[data-payment]')).toBeNull();
  expect(host.textContent).toContain("TEST-LINK");
  expect(host.textContent).toContain("número de confirmación");
});


it("lets a guest save the order link and provides a fallback without clipboard access", async () => {
  mocks.guest = true;
  const url = "https://www.notacroissant.com/guest#" + "a".repeat(43);
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ url })));
  await act(async () => root.render(createElement(GuestOrderNotice, { orderId: "guest-order" })));
  expect(host.textContent).toContain("aunque cierres esta página");
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  expect(fetch).toHaveBeenCalledWith("/api/guest/link?orderId=guest-order", expect.objectContaining({ headers: { Authorization: "Bearer guest-id-token" } }));
  expect(host.querySelector<HTMLInputElement>('input[readonly]')?.value).toBe(url);
  expect(host.textContent).toContain("Copia el enlace que aparece abajo");
});


it("requires checking the coupon again after the cart changes", async () => {
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ valid: true, code: "PARTNER5", type: "fixed", value: 500, discountCents: 500 })));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill(`input[placeholder="${t("es", "checkout.couponPlaceholder")}"]`, "PARTNER5");
  await act(async () => [...host.querySelectorAll('button')].find(b=>b.textContent===t('es','checkout.couponApply'))!.click());
  expect(host.textContent).toContain(t('es','checkout.couponApplied',{code:'PARTNER5'}));
  mocks.total = 1500;
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(host.textContent).toContain("Tu pedido cambió");
  expect(host.textContent).not.toContain(t('es','checkout.couponApplied',{code:'PARTNER5'}));
});

async function applyWelcomeCode(code = "WELCOME10") {
  await fill(`input[placeholder="${t(mocks.locale, "checkout.couponPlaceholder")}"]`, code);
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === t(mocks.locale, "checkout.couponApply"))!.click());
}

it.each(["es", "en"] as const)("offers a private pending-order link without consuming or moving the discount (%s)", async locale => {
  mocks.locale = locale;
  mocks.memberId = "member-a";
  mocks.getToken.mockResolvedValueOnce("member-id-token");
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ valid: false, reason: "Reserved", pendingOrderId: "pending_123" })));
  await act(async () => root.render(createElement(CheckoutPage)));
  await applyWelcomeCode();
  expect(host.textContent).toContain(t(locale, "checkout.couponReserved"));
  const resume = host.querySelector<HTMLAnchorElement>('a[href="/app/orders#order-pending_123"]');
  expect(resume?.textContent).toBe(t(locale, "checkout.couponResume"));
  expect(host.querySelector('a[href="/refunds"]')).not.toBeNull();
  expect(host.textContent).not.toContain(t(locale, "checkout.couponApplied", { code: "WELCOME10" }));
  expect(vi.mocked(fetch).mock.calls).toHaveLength(1);
  expect(vi.mocked(fetch).mock.calls[0][0]).toContain("/api/coupons/validate?");
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.clear).not.toHaveBeenCalled();
});

it("removes an obsolete reservation link when the customer checks another code", async () => {
  mocks.memberId = "member-a";
  mocks.getToken.mockResolvedValueOnce("member-id-token").mockResolvedValueOnce("member-id-token");
  mocks.request
    .mockResolvedValueOnce(new Response(JSON.stringify({ valid: false, pendingOrderId: "pending_123" })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ valid: true, code: "PARTNER5", type: "fixed", value: 500 })));
  await act(async () => root.render(createElement(CheckoutPage)));
  await applyWelcomeCode();
  expect(host.querySelector('a[href="/app/orders#order-pending_123"]')).not.toBeNull();
  await fill(`input[placeholder="${t("es", "checkout.couponPlaceholder")}"]`, "PARTNER5");
  expect(host.querySelector('a[href^="/app/orders#order-"]')).toBeNull();
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === t("es", "checkout.couponApply"))!.click());
  expect(host.textContent).toContain(t("es", "checkout.couponApplied", { code: "PARTNER5" }));
  expect(host.textContent).not.toContain(t("es", "checkout.couponReserved"));
});

it.each([undefined, "../another-account?order=bad"])("does not create a resume link without a valid owned order identifier (%s)", async pendingOrderId => {
  mocks.memberId = "member-a";
  mocks.getToken.mockResolvedValueOnce("member-id-token");
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ valid: false, reason: "Reservation unavailable to this account", pendingOrderId })));
  await act(async () => root.render(createElement(CheckoutPage)));
  await applyWelcomeCode();
  expect(host.textContent).toContain("Reservation unavailable to this account");
  expect(host.querySelector('a[href^="/app/orders#order-"]')).toBeNull();
});

it("ignores a reservation response after the account changes and can validate for the new account", async () => {
  mocks.memberId = "member-a";
  mocks.getToken.mockResolvedValueOnce("member-a-token").mockResolvedValueOnce("member-b-token");
  let finish!: (response: Response) => void;
  mocks.request
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ valid: false, pendingOrderId: "pending_b" })));
  await act(async () => root.render(createElement(CheckoutPage)));
  await applyWelcomeCode();
  mocks.memberId = "member-b";
  await act(async () => root.render(createElement(CheckoutPage)));
  await act(async () => finish(new Response(JSON.stringify({ valid: false, pendingOrderId: "pending_a" }))));
  expect(host.querySelector('a[href^="/app/orders#order-"]')).toBeNull();
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === t("es", "checkout.couponApply"))!.click());
  expect(host.querySelector('a[href="/app/orders#order-pending_b"]')).not.toBeNull();
  expect(host.querySelector('a[href="/app/orders#order-pending_a"]')).toBeNull();
});

it("offers the existing order when another checkout reserves the code after validation", async () => {
  mocks.memberId = "member-a";
  mocks.getToken.mockResolvedValueOnce("member-id-token").mockResolvedValueOnce("member-id-token");
  mocks.request
    .mockResolvedValueOnce(new Response(JSON.stringify({ valid: true, code: "WELCOME10", type: "percent", value: 10 })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Reserved on another order", pendingOrderId: "existing_order" }), { status: 409 }));
  await act(async () => root.render(createElement(CheckoutPage)));
  await applyWelcomeCode();
  expect(host.textContent).toContain(t("es", "checkout.couponApplied", { code: "WELCOME10" }));
  await act(async () => submit().click());
  expect(host.querySelector('a[href="/app/orders#order-existing_order"]')).not.toBeNull();
  expect(host.textContent).toContain(t("es", "checkout.couponReserved"));
  expect(host.textContent).not.toContain(t("es", "checkout.couponApplied", { code: "WELCOME10" }));
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body)).couponCode).toBe("WELCOME10");
  expect(submit().disabled).toBe(false);
  expect(submit().textContent).toContain(t("es", "checkout.continueZelle"));
  expect(host.querySelector("[data-payment]")).toBeNull();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.clear).not.toHaveBeenCalled();
});


it.each(["/app/checkout", "/app/order"])("blocks delivery below 12 pieces in %s and unlocks it at 12 without losing details", async path => {
  mocks.pathname = path; mocks.fulfillment = "delivery"; mocks.qty = 11; mocks.dozenFactor = 1 / 12;
  await act(async () => root.render(createElement(CheckoutPage)));
  if (path === "/app/order") {
    const next = [...host.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent?.includes('Continuar con mis datos'))!;
    await act(async () => next.click());
  }
  await fillManualDelivery();
  expect(host.textContent).toContain("Te falta 1 medialuna");
  expect(submit().disabled).toBe(true);
  await act(async () => submit().click());
  expect(mocks.beginGuest).not.toHaveBeenCalled();
  expect(mocks.request).not.toHaveBeenCalled();
  expect(mocks.availability).toHaveBeenCalledTimes(1);
  mocks.qty = 12;
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(host.textContent).not.toContain("Te falta 1 medialuna");
  expect(submit().disabled).toBe(false);
  expect(host.querySelector<HTMLInputElement>('input[autocomplete="name"]')?.value).toBe("Guest customer");
});

it("lets a smaller order choose pickup without the delivery minimum", async () => {
  mocks.fulfillment = "pickup"; mocks.qty = 3; mocks.dozenFactor = 1 / 12;
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  expect(submit().disabled).toBe(false);
  expect(host.textContent).not.toContain("Te faltan");
});

async function readyNearCutoff(preferredDate = "2026-10-06") {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-05T03:59:59.999Z"));
  mocks.date = preferredDate;
  mocks.timeSlot = null;
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  expect(submit().disabled).toBe(false);
}

it.each(["/app/checkout", "/app/order"])("expires an open date in %s at the exact cutoff without changing the customer's selection", async path => {
  mocks.pathname = path;
  await readyNearCutoff();
  if (path === "/app/order") await act(async () => submit().click());
  const date = () => host.querySelector<HTMLInputElement>('input[type="date"]')!;
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(date().min).toBe("2026-10-06");
  expect(submit().disabled).toBe(false);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(date().min).toBe("2026-10-07");
  expect(date().value).toBe("2026-10-06");
  expect(date().getAttribute("aria-invalid")).toBe("true");
  expect(submit().disabled).toBe(true);
  expect(host.textContent).toContain("2026-10-07");
  expect(mocks.setPreferredDate).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("revalidates before guest authentication when the submit event beats a suspended cutoff timer", async () => {
  await readyNearCutoff();
  vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
  expect(submit().disabled).toBe(false);
  await act(async () => submit().click());
  expect(mocks.beginGuest).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  expect(submit().disabled).toBe(true);
  expect(host.querySelector<HTMLInputElement>('input[type="date"]')!.min).toBe("2026-10-07");
});

it("revalidates after guest authentication if it crosses the cutoff before POST /api/orders", async () => {
  await readyNearCutoff();
  mocks.beginGuest.mockImplementationOnce(async () => {
    vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
    return "guest-id-token";
  });
  await act(async () => submit().click());
  expect(mocks.beginGuest).toHaveBeenCalledTimes(1);
  expect(fetch).not.toHaveBeenCalled();
  expect(submit().disabled).toBe(true);
  expect(host.textContent).toContain("2026-10-07");
  expect(host.textContent).not.toContain(t("es", "checkout.previousAttemptHint"));
});

it.each(["selected", "default"])("recovers an identical lost-response order with its %s date after the cutoff using the same request ID", async choice => {
  await readyNearCutoff(choice === "default" ? "" : "2026-10-06");
  mocks.request.mockRejectedValueOnce(new TypeError("Network response lost"));
  await act(async () => submit().click());
  expect(fetch).toHaveBeenCalledTimes(1);
  const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  expect(first).toMatchObject({ pickupDate: "2026-10-06", timeSlot: null });
  vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(host.querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe("2026-10-06");
  expect(submit().textContent).toBe(t("es", "checkout.checkPreviousAttempt"));
  expect(submit().disabled).toBe(false);
  expect(host.textContent).not.toContain(t("es", "ordering.dateLeadError", { date: "2026-10-07" }));
  await act(async () => submit().click());
  expect(fetch).toHaveBeenCalledTimes(2);
  const retry = JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body));
  expect(retry).toEqual(first);
  expect(host.querySelector('[data-payment="test-client-secret"]')).not.toBeNull();
  expect(mocks.setPreferredDate).not.toHaveBeenCalled();
});

it("restores the cutoff if a lost-response order's payload changes and creates a new ID only after an available date is chosen", async () => {
  await readyNearCutoff();
  mocks.request.mockRejectedValueOnce(new TypeError("Network response lost"));
  await act(async () => submit().click());
  const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(submit().disabled).toBe(false);
  await fill('input[type="tel"]', "2125555678");
  expect(submit().disabled).toBe(true);
  expect(host.textContent).toContain(t("es", "ordering.dateLeadError", { date: "2026-10-07" }));
  expect(host.textContent).not.toContain(t("es", "checkout.previousAttemptHint"));
  await act(async () => submit().click());
  expect(fetch).toHaveBeenCalledTimes(1);
  mocks.date = "2026-10-07";
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(submit().disabled).toBe(false);
  await act(async () => submit().click());
  expect(fetch).toHaveBeenCalledTimes(2);
  const next = JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body));
  expect(next).toMatchObject({ pickupDate: "2026-10-07", customerPhone: "2125555678" });
  expect(next.requestId).not.toBe(first.requestId);
});

it("keeps an expired date blocked if the server confirms that the previous attempt never reserved an order", async () => {
  await readyNearCutoff();
  mocks.request.mockRejectedValueOnce(new TypeError("Network response lost"));
  await act(async () => submit().click());
  const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Elige otra fecha." }), { status: 400 }));
  await act(async () => submit().click());
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body))).toEqual(first);
  expect(submit().disabled).toBe(true);
  expect(host.querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe("2026-10-06");
  expect(host.textContent).not.toContain(t("es", "checkout.previousAttemptHint"));
  expect(mocks.setPreferredDate).not.toHaveBeenCalled();
});

it.each(["capacity", "closure"])("lets the server recover an identical attempt after a later %s change", async change => {
  await readyNearCutoff();
  mocks.request.mockRejectedValueOnce(new TypeError("Network response lost"));
  await act(async () => submit().click());
  const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  if (change === "capacity") mocks.scheduleWarning = "Ese día ya está completo.";
  else mocks.storeOpen = false;
  vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(submit().disabled).toBe(false);
  expect(submit().textContent).toBe(t("es", "checkout.checkPreviousAttempt"));
  expect(host.textContent).not.toContain("Ese día ya está completo.");
  if (change === "closure") {
    await act(async () => host.querySelector<HTMLButtonElement>(".quick-edit")!.click());
    expect(submit().disabled).toBe(false);
    await act(async () => submit().click());
    expect(submit().textContent).toBe(t("es", "checkout.checkPreviousAttempt"));
  }
  await act(async () => submit().click());
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body))).toEqual(first);
  expect(host.querySelector('[data-payment="test-client-secret"]')).not.toBeNull();
});

it.each(["selected", "default"])("recovers a sent %s date after unmount/remount across the cutoff only when all submitted data match", async choice => {
  await readyNearCutoff(choice === "default" ? "" : "2026-10-06");
  mocks.request.mockRejectedValueOnce(new TypeError("Network response lost"));
  await act(async () => submit().click());
  const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  expect(JSON.parse(sessionStorage.getItem("nac_checkout_attempt_v1")!)).toMatchObject({ requestId: first.requestId, sent: true, pickupDate: "2026-10-06" });
  await act(async () => root.unmount());
  vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
  mocks.storeOpen = false;
  mocks.scheduleWarning = "Ese día ya está completo.";
  root = createRoot(host);
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(host.querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe("2026-10-06");
  expect(host.querySelector<HTMLInputElement>('input[type="date"]')!.min).toBe("2026-10-07");
  expect(submit().disabled).toBe(true);
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125555678");
  expect(submit().disabled).toBe(true);
  expect(host.textContent).not.toContain(t("es", "checkout.previousAttemptHint"));
  expect(fetch).toHaveBeenCalledTimes(1);
  await fill('input[type="tel"]', "2125551234");
  expect(submit().disabled).toBe(false);
  expect(submit().textContent).toBe(t("es", "checkout.checkPreviousAttempt"));
  await act(async () => submit().click());
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body))).toEqual(first);
  expect(host.querySelector('[data-payment="test-client-secret"]')).not.toBeNull();
  expect(mocks.setPreferredDate).not.toHaveBeenCalled();
});

it("does not recover an unsent attempt after authentication crossed the cutoff and the page reloaded", async () => {
  await readyNearCutoff();
  mocks.beginGuest.mockImplementationOnce(async () => {
    vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
    return "guest-id-token";
  });
  await act(async () => submit().click());
  expect(fetch).not.toHaveBeenCalled();
  expect(JSON.parse(sessionStorage.getItem("nac_checkout_attempt_v1")!).sent).toBe(false);
  await act(async () => root.unmount()); root = createRoot(host);
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  expect(submit().disabled).toBe(true);
  expect(host.textContent).not.toContain(t("es", "checkout.previousAttemptHint"));
  expect(fetch).not.toHaveBeenCalled();
});

it("can check a matching legacy v1 attempt after reload using the customer's explicit date", async () => {
  await readyNearCutoff();
  mocks.request.mockRejectedValueOnce(new TypeError("Network response lost"));
  await act(async () => submit().click());
  const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  const { fingerprint, requestId } = JSON.parse(sessionStorage.getItem("nac_checkout_attempt_v1")!);
  sessionStorage.setItem("nac_checkout_attempt_v1", JSON.stringify({ fingerprint, requestId }));
  await act(async () => root.unmount());
  vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
  root = createRoot(host);
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  expect(submit().textContent).toBe(t("es", "checkout.checkPreviousAttempt"));
  expect(submit().disabled).toBe(false);
  await act(async () => submit().click());
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body))).toEqual(first);
});

it.each(["card", "zelle"])("uses the server's reserved total for %s and its summary when prices/config change before replay", async payment => {
  if (payment === "zelle") mocks.pathname = "/app/order";
  await readyNearCutoff();
  if (payment === "zelle") await act(async () => submit().click());
  mocks.request.mockRejectedValueOnce(new TypeError("Network response lost"));
  await act(async () => submit().click());
  const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  await act(async () => root.unmount());
  vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
  mocks.total = 2500;
  mocks.cardFeePct = 4;
  root = createRoot(host);
  await act(async () => root.render(createElement(CheckoutPage)));
  if (payment === "zelle") await act(async () => submit().click());
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  expect(submit().textContent).toBe(t("es", "checkout.checkPreviousAttempt"));
  expect(host.querySelector(".pane-side")!.textContent).toContain(fmtCents(2500));
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({
    orderId: "guest-order", orderNum: "TEST-1", totalCents: 3000,
    requiresPayment: payment === "card", clientSecret: payment === "card" ? "test-client-secret" : null,
  })));
  await act(async () => submit().click());
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body))).toEqual(first);
  const summary = () => host.querySelector(payment === "card" ? ".pane-side" : 'section[aria-label="Datos para la transferencia Zelle"]')!.textContent;
  expect(summary()).toContain(fmtCents(3000));
  expect(summary()).not.toContain(fmtCents(2500));
  expect(summary()).not.toContain(fmtCents(2600));
  expect(summary()).not.toContain(t("es", "checkout.cardFee", { pct: 4 }));
  if (payment === "card") expect(host.querySelector("[data-payment]")!.getAttribute("data-payment-total")).toBe("3000");
  else expect(summary()).toContain(fmtCents(3000));
  mocks.total = 2000;
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(summary()).toContain(fmtCents(3000));
  expect(summary()).not.toContain(fmtCents(2000));
});

it.each([undefined, null, "3000", -1, 2.5, Number.MAX_SAFE_INTEGER + 1])("keeps an order recoverable instead of inventing a payment total when the response total is %s", async totalCents => {
  await readyNearCutoff();
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({
    orderId: "guest-order", orderNum: "TEST-1", totalCents, requiresPayment: true, clientSecret: "test-client-secret",
  })));
  await act(async () => submit().click());
  expect(host.querySelector("[data-payment]")).toBeNull();
  expect(mocks.push).not.toHaveBeenCalled();
  expect(mocks.clear).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(t("es", "checkout.createError"));
  expect(submit().textContent).toBe(t("es", "checkout.checkPreviousAttempt"));
  expect(sessionStorage.getItem("nac_checkout_attempt_v1")).not.toBeNull();
});

it("accepts a zero total confirmed by the server without requiring a positive or live cart amount", async () => {
  await readyNearCutoff();
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({
    orderId: "free-order", orderNum: "FREE-1", totalCents: 0, requiresPayment: false, clientSecret: null,
  })));
  await act(async () => submit().click());
  expect(mocks.push).toHaveBeenCalledWith("/app/confirm?order=free-order");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.querySelector("[data-payment]")).toBeNull();
});

it("lets a reloaded Zelle link reach its details after closure, but only sends again after re-entering the exact prior payload", async () => {
  mocks.pathname = "/app/order";
  await readyNearCutoff("");
  await act(async () => submit().click());
  const fillNote = async () => {
    const textarea = host.querySelector<HTMLTextAreaElement>("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, "A prior note");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  await fillNote();
  mocks.request.mockRejectedValueOnce(new TypeError("Network response lost"));
  await act(async () => submit().click());
  const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  expect(first).toMatchObject({ pickupDate: "2026-10-06", notes: "A prior note", checkoutMode: "zelle-link" });
  expect(sessionStorage.getItem("nac_checkout_attempt_v1")).not.toContain("A prior note");
  await act(async () => root.unmount());
  vi.setSystemTime(new Date("2026-10-05T04:00:00.001Z"));
  mocks.storeOpen = false;
  root = createRoot(host);
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(host.querySelector('[aria-current="step"]')?.textContent).toContain("Elige");
  expect(submit().disabled).toBe(false);
  await act(async () => submit().click());
  expect(host.querySelector('[aria-current="step"]')?.textContent).toContain("Tus datos");
  expect(submit().disabled).toBe(true);
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  expect(submit().disabled).toBe(true); // The prior note still does not match.
  expect(fetch).toHaveBeenCalledTimes(1);
  await fillNote();
  expect(submit().disabled).toBe(false);
  expect(submit().textContent).toBe(t("es", "checkout.checkPreviousAttempt"));
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({
    orderId: "link-order", orderNum: "TEST-LINK", totalCents: 3000, requiresPayment: false, clientSecret: null,
  })));
  await act(async () => submit().click());
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body))).toEqual(first);
  expect(host.querySelector('section[aria-label="Datos para la transferencia Zelle"]')?.textContent).toContain(fmtCents(3000));
});


it.each(["/app/checkout", "/app/order"])("saves affirmative SMS separately from payment and resets it when the phone changes: %s", async pathname => {
  mocks.pathname = pathname;
  mocks.request.mockResolvedValue(new Response(JSON.stringify({ orderId: "sms-order", orderNum: "TEST-SMS", totalCents: 3000, requiresPayment: false })));
  await act(async () => root.render(createElement(CheckoutPage)));
  if (pathname === "/app/order") await act(async () => submit().click());
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  const checkbox = host.querySelector<HTMLInputElement>('input[name="smsConsent"]')!;
  expect(checkbox.checked).toBe(false);
  await act(async () => checkbox.click());
  expect(checkbox.checked).toBe(true);
  await fill('input[type="tel"]', "6465551234");
  expect(checkbox.checked).toBe(false);
  expect(submit().disabled).toBe(false);
  await act(async () => checkbox.click());
  await act(async () => submit().click());
  const call = vi.mocked(fetch).mock.calls.find(c => c[0] === "/api/orders")!;
  expect(JSON.parse(String(call[1]?.body))).toMatchObject({ customerPhone: "6465551234", smsConsent: true, smsConsentLocale: "es", smsConsentVersion: SMS_CONSENT_VERSION });
});

it.each([
  ["/app/checkout", "es"], ["/app/checkout", "en"],
  ["/app/order", "es"], ["/app/order", "en"],
] as const)("keeps both opt-ins visible and accepts only deliberate, current consent (%s, %s)", async (pathname, locale) => {
  mocks.pathname = pathname;
  mocks.locale = locale;
  window.history.replaceState(null, "", `${pathname}?step=details`);
  await act(async () => root.render(createElement(CheckoutPage)));
  const sms = host.querySelector<HTMLInputElement>('input[name="smsConsent"]')!;
  const whatsapp = host.querySelector<HTMLInputElement>('input[name="whatsappConsent"]')!;
  for (const input of [sms, whatsapp]) {
    expect(input.closest("details")).toBeNull();
    expect(input.checked).toBe(false);
    expect(input.closest('section[aria-labelledby="checkout-updates-title"]')).not.toBeNull();
  }
  expect(host.querySelector<HTMLElement>(".pane-main")?.style.display).not.toBe("none");
  expect(host.querySelector("#checkout-contact-title")!.compareDocumentPosition(sms) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  expect(host.querySelector("#checkout-delivery-title")!.compareDocumentPosition(host.querySelector("#checkout-contact-title")!) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  await fill('input[type="tel"]', "2125551234");
  // The whole text label activates the native checkbox, not just its small square.
  await act(async () => whatsapp.closest("label")!.click());
  expect(whatsapp.checked).toBe(true); expect(sms.checked).toBe(false);
  await act(async () => sms.closest("label")!.click());
  expect(sms.checked).toBe(true); expect(whatsapp.checked).toBe(false);
  await act(async () => sms.closest("label")!.click());
  expect(sms.checked).toBe(false); expect(whatsapp.checked).toBe(false);
  await act(async () => whatsapp.closest("label")!.click());
  await fill('input[type="tel"]', "6465551234");
  expect(whatsapp.checked).toBe(false);
  await act(async () => whatsapp.closest("label")!.click());
  mocks.locale = locale === "es" ? "en" : "es";
  await act(async () => root.render(createElement(CheckoutPage)));
  expect(sms.checked).toBe(false); expect(whatsapp.checked).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});

it("opens the real optional SMS form through its public direct link without choosing products first", async () => {
  mocks.pathname = "/app/order";
  window.history.replaceState(null, "", "/app/order?step=details#sms-consent");
  try {
    await act(async () => root.render(createElement(CheckoutPage)));
    expect(host.querySelector<HTMLElement>(".pane-main")?.style.display).not.toBe("none");
    expect(host.querySelector<HTMLInputElement>('input[name="smsConsent"]')?.checked).toBe(false);
    expect(host.querySelector<HTMLInputElement>('input[name="smsConsent"]')?.closest("details")).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  } finally { window.history.replaceState(null, "", "/"); }
});


it("releases a stalled submission after its timeout and retries the same order", async () => {
  const controller = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
  mocks.request.mockImplementationOnce((_url, options) => new Promise((_resolve, reject) => {
    options?.signal?.addEventListener("abort", () => reject(new DOMException("Timed out", "TimeoutError")), { once: true });
  }));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[autocomplete="name"]', "Guest customer");
  await fill('input[type="email"]', "guest@example.com");
  await fill('input[type="tel"]', "2125551234");
  await act(async () => submit().click());
  expect(submit().disabled).toBe(true);
  expect(timeout).toHaveBeenCalledWith(30000);
  const first = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
  await act(async () => controller.abort());
  expect(submit().disabled).toBe(false);
  expect(host.textContent).toContain("comprobar este mismo pedido");
  expect(host.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe("guest@example.com");
  timeout.mockRestore();
  await act(async () => submit().click());
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body)).requestId).toBe(first.requestId);
  expect(host.querySelector('[data-payment]')).not.toBeNull();
});



it.each(["es", "en"] as const)("identifies each contact field, focuses it and preserves the basket (%s)", async locale => {
  mocks.locale = locale;
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('[data-checkout-field="name"]', "Test buyer");
  await fill('[data-checkout-field="email"]', "buyer@example.invalid");
  await fill('[data-checkout-field="phone"]', "abc");
  await act(async () => submit().click());
  const phone = host.querySelector<HTMLInputElement>('[data-checkout-field="phone"]')!;
  expect(document.activeElement).toBe(phone);
  expect(phone.value).toBe("abc");
  expect(phone.getAttribute("aria-invalid")).toBe("true");
  expect(phone.getAttribute("aria-describedby")).toBe("checkout-phone-error");
  expect(host.querySelector("#checkout-phone-error")?.textContent).toBe(t(locale, "checkout.phoneError"));
  expect(host.querySelector('[data-checkout-field="email"]')?.getAttribute("aria-invalid")).toBe("false");
  expect(mocks.beginGuest).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
  expect(mocks.clear).not.toHaveBeenCalled();
  await fill('[data-checkout-field="phone"]', "+1 (212) 555-0100");
  expect(host.querySelector("#checkout-phone-error")).toBeNull();
  await fill('[data-checkout-field="email"]', "invalid");
  await act(async () => submit().click());
  expect(document.activeElement?.getAttribute("data-checkout-field")).toBe("email");
  expect(host.querySelector("#checkout-email-error")?.textContent).toBe(t(locale, "checkout.emailError"));
  await fill('[data-checkout-field="email"]', "buyer@example.invalid");
  await fill('[data-checkout-field="name"]', "A");
  await act(async () => submit().click());
  expect(document.activeElement?.getAttribute("data-checkout-field")).toBe("name");
  expect(phone.value).toBe("+1 (212) 555-0100");
  await fill('[data-checkout-field="name"]', "Test buyer");
  await act(async () => submit().click());
  expect(host.querySelector("[data-payment]")).not.toBeNull();
});

it("maps a server contact rejection to the matching field and allows correction", async () => {
  mocks.beginGuest.mockRejectedValueOnce(new ContactValidationError("phone", "Invalid contact"));
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('[data-checkout-field="name"]', "Test buyer");
  await fill('[data-checkout-field="email"]', "buyer@example.invalid");
  await fill('[data-checkout-field="phone"]', "2125550100");
  await act(async () => submit().click());
  expect(document.activeElement?.getAttribute("data-checkout-field")).toBe("phone");
  expect(host.querySelector("#checkout-phone-error")).not.toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  await fill('[data-checkout-field="phone"]', "2125550101");
  await act(async () => submit().click());
  expect(host.querySelector("[data-payment]")).not.toBeNull();
});

for (const locale of ["es", "en"] as const) {
  it.each([
    ["pending", { paymentMethod: "card", paymentStatus: "pending" }, true],
    ["failed", { paymentMethod: "card", paymentStatus: "failed" }, true],
    ["coordination", { fulfillment: "delivery", paymentStatus: "pending", confirmedDate: null }, false],
    ["zellePending", { paymentMethod: "zelle", paymentStatus: "pending" }, true],
    ["zelleReview", { paymentMethod: "zelle", paymentStatus: "pending", zelleProofUrl: "receipt" }, false],
    ["paid", { paymentStatus: "paid" }, false],
    ["cancelled", { cancelledAt: 123 }, false],
  ] as const)("renders an honest %s confirmation and the correct next action (" + locale + ")", async (state, patch, actionable) => {
    mocks.locale = locale; mocks.search = "order=guest-order";
    mocks.getToken.mockResolvedValue("guest-token");
    const data = { orderNum: "QA-NO-PREPARAR", status: 0, items: [], totalCents: 3000, fulfillment: "pickup", paymentMethod: "card", paymentStatus: "pending", ...patch };
    mocks.getDoc.mockResolvedValue({ id: "guest-order", exists: () => true, data: () => data });
    await act(async () => root.render(createElement(ConfirmPage)));
    expect(host.querySelector("h1")?.textContent).toBe(t(locale, state === "paid" ? "confirm.design.thanks" : `confirm.${state}Title`));
    if (state === "paid") expect(host.textContent).toContain(t(locale, "confirm.paidTitle"));
    expect(!!host.querySelector('a[href="/app/pay?order=guest-order"]')).toBe(actionable);
    if (state !== "paid") expect(host.textContent).not.toContain(t(locale, "confirm.pickupBody"));
    expect(fetch).toHaveBeenCalledWith("/api/orders/confirm-payment", expect.objectContaining({ body: JSON.stringify({ orderId: "guest-order" }) }));
    expect(mocks.clear).not.toHaveBeenCalled();
  });

  it("does not describe an accepted receipt as verified money (" + locale + ")", async () => {
    mocks.locale = locale; mocks.search = "order=guest-order";
    const data = { id: "guest-order", orderNum: "QA", status: 0, totalCents: 3000, items: [], fulfillment: "pickup", paymentMethod: "zelle", checkoutMode: "zelle-link", paymentStatus: "pending", confirmedDate: "2099-09-19", zelleProofUrl: "receipt", zelleProofSha256: "hash", zelleProofAmountCents: 3000, zelleOrderConfirmedAt: 1 } as unknown as Order;
    data.zelleOrderConfirmedSignature = zelleConfirmationSignature(data);
    mocks.getDoc.mockResolvedValue({ id: data.id, exists: () => true, data: () => data });
    await act(async () => root.render(createElement(ConfirmPage)));
    expect(host.querySelector("h1")?.textContent).toBe(t(locale, "confirm.zelleReviewTitle"));
    expect(host.textContent).toContain(t(locale, "confirm.receiptAcceptedBody"));
    expect(host.textContent).not.toContain(t(locale, "orders.paidConfirmed"));
  });
}

it("preserves a cleared date and rejects an invalid explicit date without posting", async () => {
  mocks.memberId = "member-a";
  mocks.getToken.mockResolvedValue("member-id-token");
  mocks.setPreferredDate.mockImplementation((value: string) => { mocks.date = value; root.render(createElement(CheckoutPage)); });
  await act(async () => root.render(createElement(CheckoutPage)));
  await fill('input[type="date"]', "");
  expect(host.querySelector<HTMLInputElement>('input[type="date"]')?.value).toBe("");
  expect(submit().disabled).toBe(true);
  await fill('input[type="date"]', "2026-10-26");
  expect(host.querySelector<HTMLInputElement>('input[type="date"]')?.value).toBe("2026-10-26");
  expect(host.querySelector('[data-checkout-field="date"]')?.getAttribute("aria-describedby")).toBe("checkout-date-error");
  await act(async () => submit().click()); expect(fetch).not.toHaveBeenCalled();
  await fill('input[type="date"]', "2099-09-19");
  await act(async () => submit().click());
  const sent = JSON.parse(String(vi.mocked(fetch).mock.calls.find(([url]) => url === "/api/orders")![1]?.body));
  expect(sent.pickupDate).toBe("2099-09-19");
  mocks.setPreferredDate.mockReset();
});

it.each(["es", "en"] as const)("does not resubmit a rejected address until it changes (%s)", async locale => {
  mocks.locale = locale; mocks.fulfillment = "delivery";
  mocks.request.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Falta el número de la calle: sin él sólo se sabe la cuadra" }), { status: 400 }));
  await act(async () => root.render(createElement(CheckoutPage))); await fillManualDelivery();
  await act(async () => submit().click());
  expect(document.activeElement?.getAttribute("data-checkout-field")).toBe("street");
  await act(async () => submit().click());
  expect(vi.mocked(fetch).mock.calls.filter(([url]) => url === "/api/orders")).toHaveLength(1);
  await fill('[data-checkout-field="street"]', "125 Main St");
  expect(host.querySelector("#checkout-address-error")).toBeNull();
  expect(mocks.clear).not.toHaveBeenCalled();
});
