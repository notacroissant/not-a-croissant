// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import type { Order } from "../types";
import { customerOrderSummary, type CustomerOrderSummary } from "../customerOrderSummary";
const mocks = vi.hoisted(() => ({ locale: "es" as "es" | "en" }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: mocks.locale }) }));
vi.mock("@/lib/imageCompress", () => ({ DOC_OPTS: {}, compressImage: async (file: File) => file }));
vi.mock("next/dynamic", () => ({ default: () => (props: { totalCents: number }) => createElement("div", { "data-stripe-total": props.totalCents }, "Stripe") }));
vi.mock("@/components/portal/ZelleInstructions", () => ({ default: () => createElement("div", null, "Zelle instructions") }));
import Page from "@/app/complete-order/page";
const source = { id: "manual-1", orderNum: "NOT-TEST", userId: "manual", source: "manual", customerName: "Test Buyer", customerEmail: "test@example.test", customerPhone: "2125550100", status: 1, fulfillment: "delivery", pickupDate: "2026-10-25", confirmedDate: "2026-10-25", timeSlot: "midday", totalCents: 3500, deliveryFeeCents: 500, paymentMethod: "zelle", paymentStatus: "pending", items: [{ name: "Classics", qty: 1, unit: "dozen", lineTotalCents: 3000 }], address: { line1: "10 Original St", city: "New York", zip: "10001" } } as unknown as Order;
let value: CustomerOrderSummary = customerOrderSummary(source), host: HTMLDivElement, root: Root;
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === text)!;
beforeEach(() => {
  mocks.locale = "es"; value = customerOrderSummary(source);
  sessionStorage.clear(); window.history.replaceState(null, "", `/complete-order?lang=es#manual-1.${"a".repeat(43)}`);
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-21T20:00:00Z"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(value))));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
it.each(["es", "en"] as const)("shows the private pickup address and directions after payment (%s)", async locale => {
  mocks.locale = locale;
  value = { ...customerOrderSummary({ ...source, fulfillment: "pickup", paymentStatus: "paid", address: null }),
    pickupDetails: { address: "10 Private Test St, New York, NY", mapsUrl: "https://www.google.com/maps/search/?api=1&query=10%20Private%20Test%20St" } };
  await act(async () => root.render(<Page />));
  expect(host.textContent).toContain("10 Private Test St, New York, NY");
  const link = [...host.querySelectorAll("a")].find(a => a.textContent === (locale === "en" ? "Get directions" : "Cómo llegar"));
  expect(link?.href).toBe(value.pickupDetails!.mapsUrl); expect(link?.rel).toContain("noreferrer");
  expect(host.textContent).toContain(locale === "en" ? "private residence" : "domicilio particular");
  value = { ...value, cancelled: true, pickupDetails: null };
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(host.textContent).not.toContain("10 Private Test St");
});
it.each(["es", "en"] as const)("opens the order dashboard, not a mandatory completion form (%s)", async locale => {
  mocks.locale = locale;
  await act(async () => root.render(<Page />));
  expect(host.querySelector("h1")?.textContent).toContain(locale === "en" ? "Your order" : "Tu pedido");
  expect(host.textContent).toContain("NOT-TEST"); expect(host.textContent).toContain("Classics"); expect(host.textContent).toContain("$35.00"); expect(host.textContent).toContain("10 Original St");
  expect(host.querySelector("form")).toBeNull(); expect(window.location.hash).toBe(""); expect(window.location.search).toContain("lang=es");
  expect(vi.mocked(fetch).mock.calls.every(([url, init]) => url === "/api/manual-order-complete" && JSON.parse(String(init?.body)).action === "read")).toBe(true);
});
it.each(["es", "en"] as const)("payment action scrolls safely without destroying private-link access (%s)", async locale => {
  mocks.locale = locale;
  value = customerOrderSummary({ ...source, status: 0, fulfillment: "pickup", confirmedDate: null, address: null });
  await act(async () => root.render(<Page />));
  const payment = host.querySelector<HTMLElement>('[id="order-payment"]')!;
  expect(payment).not.toBeNull();
  expect(host.querySelector('details')?.open).toBe(false);
  const scrollTo = vi.fn();
  payment.scrollIntoView = scrollTo;
  const initialUrl = window.location.href;
  const action = button(locale === "en" ? "See Zelle payment details" : "Ver datos para pagar por Zelle");
  expect(action.tagName).toBe("BUTTON");
  const readsBefore = vi.mocked(fetch).mock.calls.length;
  await act(async () => action.click());
  expect(scrollTo).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
  expect(document.activeElement).toBe(payment);
  expect(window.location.href).toBe(initialUrl);
  expect(vi.mocked(fetch).mock.calls.length).toBe(readsBefore);
  expect(host.textContent).toContain("NOT-TEST");
  expect(host.textContent).not.toContain("no podemos abrir tu pedido");
  // Old bookmarks that contain our former #order-payment section must also
  // remain readable when a same-order token is already in session storage.
  await act(async () => {
    window.history.replaceState(null, "", window.location.pathname + window.location.search + "#order-payment");
    window.dispatchEvent(new Event("hashchange"));
  });
  expect(window.location.hash).toBe("");
  expect(host.textContent).toContain("NOT-TEST");
  expect(host.textContent).toContain("Zelle instructions");
});
it("updates order progress without overwriting a customer's unsaved contact edits", async () => {
  await act(async () => root.render(<Page />)); await act(async () => button("Editar mis datos").click());
  const name = host.querySelector<HTMLInputElement>('input[autocomplete="name"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(name, "Unsaved Customer"); name.dispatchEvent(new Event("input", { bubbles: true })); });
  value = customerOrderSummary({ ...source, status: 2 });
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(host.querySelector('[aria-label="Estado del pedido"] h2')?.textContent).toBe("Listo para entregar"); expect(name.value).toBe("Unsaved Customer");
});
it.each(["es", "en"] as const)("makes the Zelle recipient and receipt step immediately visible in the private link (%s)", async locale => {
  mocks.locale = locale;
  await act(async () => root.render(<Page />));
  const payment = host.querySelector('[aria-label="' + (locale === "en" ? "Payment" : "Pago") + '"]')!;
  const fulfillment = host.querySelector('[aria-label="' + (locale === "en" ? "Delivery or pickup" : "Entrega o retiro") + '"]')!;
  expect(payment).not.toBeNull();
  expect(payment.textContent).toContain("Zelle instructions");
  expect(payment.textContent).toContain(locale === "en" ? "Upload your Zelle receipt" : "Sube tu comprobante de Zelle");
  expect(payment.querySelector('input[type="file"]')).not.toBeNull();
  expect(payment.querySelector('details')).toBeNull();
  expect(host.textContent?.indexOf(locale === "en" ? "Payment" : "Pago")).toBeLessThan(host.textContent!.indexOf(locale === "en" ? "What you ordered" : "Lo que pediste"));
  expect(payment.compareDocumentPosition(fulfillment) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
it("lets a pickup customer see transfer details even if their pickup date has not been confirmed", async () => {
  value = customerOrderSummary({ ...source, status: 0, fulfillment: "pickup", confirmedDate: null, address: null });
  await act(async () => root.render(<Page />));
  expect(host.textContent).toContain("Zelle instructions");
  expect(host.textContent).toContain("Consulta abajo el titular");
  expect(host.querySelector('input[type="file"]')).not.toBeNull();
});
it("keeps unapproved delivery reservations away from Zelle instructions and receipt upload", async () => {
  value = customerOrderSummary({ ...source, status: 0, confirmedDate: null });
  await act(async () => root.render(<Page />));
  expect(host.textContent).not.toContain("Zelle instructions");
  expect(host.querySelector('input[type="file"]')).toBeNull();
  expect(host.textContent).toContain("antes de pagar");
});
it("shows payment verification independently and removes upload once paid", async () => {
  await act(async () => root.render(<Page />));
  value = customerOrderSummary({ ...source, paymentStatus: "paid", zelleProofUrl: "private" });
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(host.querySelector('[aria-label="Pago"]')?.textContent).toContain("Pagado");
  expect(host.querySelector('input[type="file"]')).toBeNull(); expect(host.textContent).not.toContain("private");
});
it("clears sensitive order content when a refresh reports an expired or revoked link", async () => {
  await act(async () => root.render(<Page />));
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: "expired" }), { status: 403 }));
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(host.textContent).toContain("caducado"); expect(host.textContent).not.toContain("Test Buyer"); expect(host.textContent).not.toContain("10 Original St");
  const count = vi.mocked(fetch).mock.calls.length; await act(async () => { await vi.advanceTimersByTimeAsync(120_000); }); expect(fetch).toHaveBeenCalledTimes(count);
});
it("does not poll in a hidden tab and refreshes when it becomes visible", async () => {
  await act(async () => root.render(<Page />)); vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); }); expect(fetch).toHaveBeenCalledTimes(1);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  await act(async () => document.dispatchEvent(new Event("visibilitychange"))); expect(fetch).toHaveBeenCalledTimes(2);
});
it("keeps a cancelled order readable with no editing or receipt upload", async () => {
  value = customerOrderSummary({ ...source, cancelledAt: 123, paymentStatus: "refunded" });
  await act(async () => root.render(<Page />));
  expect(host.textContent).toContain("Cancelado"); expect(host.textContent).toContain("Reembolsado"); expect(host.querySelector("form")).toBeNull(); expect(button("Editar mis datos")).toBeUndefined(); expect(host.querySelector('input[type="file"]')).toBeNull();
});
it("offers assisted recovery without asserting that the order was cancelled", async () => {
  window.history.replaceState(null, "", "/complete-order?order=manual-1");
  await act(async () => root.render(<Page />));
  expect(host.textContent).toContain("no significa que tu pedido se haya cancelado");
  expect(host.textContent).toContain("No hagas otro pedido");
  expect(host.querySelector('a[href^="mailto:orders@notacroissant.com"]')).not.toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});
it("copies the full private link after the address bar was stripped", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  await act(async () => root.render(<Page />));
  expect(window.location.hash).toBe("");
  await act(async () => button("Copiar mi enlace privado").click());
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/complete-order?lang=es#manual-1.${"a".repeat(43)}`);
});
it("clears the previous customer's content on an invalid fragment", async () => {
  await act(async () => root.render(<Page />));
  await act(async () => {
    window.history.replaceState(null, "", "/complete-order#invalid");
    window.dispatchEvent(new Event("hashchange"));
  });
  expect(host.textContent).not.toContain("Test Buyer");
  expect(host.textContent).not.toContain("10 Original St");
});

it.each(["es", "en"] as const)("requires a usable phone when editing details (%s)", async locale => {
  mocks.locale = locale; value = customerOrderSummary({ ...source, customerPhone: "" });
  await act(async () => root.render(<Page />));
  await act(async () => button(locale === "en" ? "Edit my details" : "Editar mis datos").click());
  const phone = host.querySelector<HTMLInputElement>('input[type="tel"]')!;
  expect(phone.required).toBe(true); expect(phone.checkValidity()).toBe(false);
  expect(phone.closest("label")?.textContent).toContain(locale === "en" ? "required" : "obligatorio");
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(vi.mocked(fetch).mock.calls.some(([, init]) => JSON.parse(String(init?.body)).action === "save")).toBe(false);
});
it("changes payment on the existing private order and displays the server total", async () => {
  await act(async () => root.render(<Page />));
  await act(async () => button("Cambiar método de pago / Pagar").click());
  vi.mocked(fetch).mockImplementation(async url => {
    if (url === "/api/manual-order-pay") {
      value = customerOrderSummary({ ...source, paymentMethod: "card", totalCents: 3605, cardFeeCents: 105 });
      return new Response(JSON.stringify({ totalCents: 3605, cardFeeCents: 105, clientSecret: "test_secret" }));
    }
    return new Response(JSON.stringify(value));
  });
  await act(async () => button("Tarjeta / Apple Pay").click());
  expect(host.querySelector("[data-stripe-total]")?.getAttribute("data-stripe-total")).toBe("3605");
  const call = vi.mocked(fetch).mock.calls.find(([url]) => url === "/api/manual-order-pay")!;
  expect(JSON.parse(String(call[1]?.body))).toEqual({ orderId: "manual-1", token: "a".repeat(43), method: "card" });
  expect(host.textContent).toContain("El pago sigue pendiente");
});
it.each([{ paymentStatus: "paid" as const }, { zelleProofUrl: "receipt" }, { confirmedDate: null }])("hides payment switching when unsafe %j", async patch => {
  value = customerOrderSummary({ ...source, ...patch });
  await act(async () => root.render(<Page />));
  expect(button("Cambiar método de pago / Pagar")).toBeUndefined();
});


it("keeps the pickup address and payment controls hidden until the buyer verifies their email", async () => {
  let verified = false;
  value = { ...customerOrderSummary({ ...source, fulfillment: "pickup", paymentStatus: "paid" }),
    pickupDetails: { address: "10 Private Test St, New York, NY", mapsUrl: "https://www.google.com/maps?q=pickup" } };
  vi.mocked(fetch).mockImplementation(async (_, options) => {
    const payload = JSON.parse(String(options?.body));
    if (payload.action === "send-code") return new Response(JSON.stringify({ ok: true }));
    if (payload.action === "verify-code") {
      expect(payload.code).toBe("012345");
      verified = true;
      return new Response(JSON.stringify({ ok: true }));
    }
    return new Response(JSON.stringify(verified ? value : {
      verified: false, canVerify: true, tracking: { orderNum: source.orderNum, status: 1, fulfillment: "pickup", cancelled: false },
    }));
  });

  await act(async () => root.render(<Page />));
  expect(host.textContent).toContain("En preparación");
  expect(host.textContent).not.toContain("10 Private Test St");
  expect(host.querySelector('[aria-label="Pago"]')).toBeNull();
  await act(async () => button("Enviarme un código").click());
  const input = host.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "012345");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(host.textContent).toContain("10 Private Test St");
  expect(host.querySelector('[aria-label="Pago"]')).not.toBeNull();
});
