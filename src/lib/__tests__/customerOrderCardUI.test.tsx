// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Order } from "../types";

const mock = vi.hoisted(() => ({
  locale: "en" as "en" | "es",
  auth: { user: { uid: "customer-1" }, getToken: async () => "test-token" },
  upload: vi.fn(async (_id: string, _file: File) => {}),
  copy: vi.fn(async (_text: string) => {}),
}));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: mock.locale }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => mock.auth }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => ({
  zelleName: "Wilfred Del Pozo", zelleRecipient: "hi.notacroissant@gmail.com",
}) }));
vi.mock("@/components/portal/useZelleUpload", () => ({ useZelleUpload: () => mock.upload }));
vi.mock("@/components/portal/OrderWhatsAppButton", () => ({ default: () => createElement("a", { href: "#help" }, "Contact NOT") }));
vi.mock("@/components/portal/OrderJourney", () => ({ default: () => createElement("div", null, "Production tracking") }));
vi.mock("@/app/app/orders/DeliveryTracker", () => ({ default: () => createElement("div", null, "Live tracking") }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => createElement("a", { href, ...props }, children) }));

import CustomerOrderCard from "@/app/app/orders/CustomerOrderCard";

const sample = (patch: Partial<Order> = {}) => ({
  id: "order-1", orderNum: "NAC-TEST", customerName: "Example", status: 0, createdAt: Date.parse("2026-11-10T14:00:00Z"),
  fulfillment: "pickup", paymentMethod: "zelle", paymentStatus: "pending", totalCents: 1500,
  pickupDate: "2026-11-26", confirmedDate: null, items: [{ productId: "cf", name: "Classic fresh", unit: "dozen", qty: .5, lineTotalCents: 1500 }],
  ...patch,
}) as Order;

let host: HTMLDivElement, root: Root;
const onRepeat = vi.fn();
beforeEach(() => {
  mock.locale = "en"; vi.clearAllMocks();
  mock.upload.mockResolvedValue(undefined);
  mock.copy.mockResolvedValue(undefined);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: mock.copy } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = (o: Order) => act(async () => root.render(createElement(CustomerOrderCard, { order: o, onRepeat })));
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent?.trim() === label)!;

it.each(["es", "en"] as const)("makes the saved Zelle payment, recipient and receipt steps visible without a menu (%s)", async locale => {
  mock.locale = locale;
  await render(sample());
  expect(host.querySelector('[data-group="action"]')).not.toBeNull();
  expect(host.textContent).toContain("hi.notacroissant@gmail.com");
  expect(host.textContent).toContain("Wilfred Del Pozo");
  expect(host.textContent).toContain("NAC-TEST");
  expect(host.textContent).toContain("$15.00");
  expect(host.textContent).toContain(locale === "en" ? "Upload your receipt" : "Sube tu comprobante");
  expect(host.querySelector('input[type="file"]')).not.toBeNull();
  expect(host.querySelector("details")?.open).toBe(false);
  expect(host.textContent).toContain(locale === "en" ? "Not confirmed yet" : "Aún sin confirmar");
  await act(async () => button(locale === "en" ? "Copy" : "Copiar").click());
  expect(mock.copy).toHaveBeenCalledWith("hi.notacroissant@gmail.com");
});

it("uploads proof once after selection and does not treat a submitted receipt as bank payment", async () => {
  await render(sample());
  const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  const photo = new File(["receipt"], "receipt.png", { type: "image/png" });
  Object.defineProperty(input, "files", { configurable: true, value: [photo] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  expect(host.textContent).toContain("receipt.png");
  const sendButton = button("Send receipt");
  await act(async () => { sendButton.click(); sendButton.click(); });
  expect(mock.upload).toHaveBeenCalledExactlyOnceWith("order-1", photo);
  expect(host.textContent).toContain("NOT will verify the transfer");
  expect(host.textContent).not.toContain("Payment confirmed");
});

it("moves cancelled orders into history and doesn't show payment instructions", async () => {
  await render(sample({ cancelledAt: Date.now() }));
  expect(host.querySelector('[data-group="history"]')).not.toBeNull();
  expect(host.textContent).toContain("Order cancelled");
  expect(host.textContent).not.toContain("hi.notacroissant@gmail.com");
  await act(async () => button("Order again").click());
  expect(onRepeat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ orderNum: "NAC-TEST" }));
});

it("shows paid preparation clearly, leaving timeline and help behind secondary details", async () => {
  await render(sample({ paymentStatus: "paid", status: 1, confirmedDate: "2026-11-26" }));
  expect(host.querySelector('[data-group="progress"]')).not.toBeNull();
  expect(host.textContent).toContain("We're preparing your order");
  expect(host.querySelector('input[type="file"]')).toBeNull();
  const details = host.querySelector("details")!;
  expect(details.open).toBe(false);
  expect(details.textContent).toContain("Production tracking");
  expect(details.textContent).toContain("Contact NOT");
});

it.each(["es", "en"] as const)("loads pickup details privately only after payment and keeps them visible outside collapsed details (%s)", async locale => {
  mock.locale = locale;
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ pickupDetails: {
    address: "10 Private Test St, New York, NY", mapsUrl: "https://www.google.com/maps/search/?api=1&query=10%20Private%20Test%20St",
  } })));
  vi.stubGlobal("fetch", fetcher);
  await render(sample()); expect(fetcher).not.toHaveBeenCalled(); expect(host.textContent).not.toContain("10 Private Test St");
  await render(sample({ paymentStatus: "paid" }));
  expect(fetcher).toHaveBeenCalledWith("/api/orders/pickup-details?orderId=order-1", expect.objectContaining({ cache: "no-store", headers: { Authorization: "Bearer test-token" } }));
  const panel = host.querySelector('[aria-label="' + (locale === "en" ? "Pickup location" : "Punto de recogida") + '"]');
  expect(panel?.textContent).toContain("10 Private Test St"); expect(panel?.closest("details")).toBeNull();
  await render(sample({ paymentStatus: "paid", fulfillment: "delivery" }));
  expect(host.textContent).not.toContain("10 Private Test St");
});

it("does not invite payment before staff confirms delivery arrangements", async () => {
  await render(sample({ fulfillment: "delivery", confirmedDate: null }));
  expect(host.querySelector('[data-group="progress"]')).not.toBeNull();
  expect(host.textContent).toContain("Please do not pay yet");
  expect(host.querySelector('input[type="file"]')).toBeNull();
});

