// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import OrdersPage from "@/app/app/orders/page";
import { t } from "../i18n";
import type { Order } from "../types";

type OrderSnapshot = { docs: { id: string; data: () => Order }[] };
const state = vi.hoisted(() => ({
  user: { uid: "test-owner" },
  ordersChanged: null as ((snapshot: OrderSnapshot) => void) | null,
  unsubscribe: vi.fn(), scroll: vi.fn(), setCart: vi.fn(), push: vi.fn(),
}));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ setCart: state.setCart }) }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: "es", t: (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t("es", key, vars) }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: state.push }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => name,
  doc: (_db: unknown, ...parts: string[]) => parts.join("/"),
  query: (ref: unknown) => ref, where: vi.fn(),
  onSnapshot: (_query: unknown, listener: (snapshot: OrderSnapshot) => void) => {
    state.ordersChanged = listener;
    return state.unsubscribe;
  },
}));
vi.mock("@/lib/maps", () => ({ liveTrackingEnabled: () => false }));
vi.mock("@/components/portal/useInvoiceSync", () => ({ useInvoiceSync: () => ({ failed: false }) }));
vi.mock("@/components/portal/useZelleUpload", () => ({ useZelleUpload: () => vi.fn() }));
vi.mock("@/components/portal/OrderJourney", () => ({ default: () => null }));

let host: HTMLDivElement, root: Root;
let originalScroll: PropertyDescriptor | undefined;
const order = (id: string, patch: Partial<Order> = {}): Order => ({
  id, userId: state.user.uid, orderNum: `TEST-${id}`, customerName: "Synthetic customer", customerEmail: "test@example.com",
  items: [], totalCents: 3000, status: 0, paymentStatus: "pending", paymentMethod: "card", fulfillment: "pickup", createdAt: 1000,
  ...patch,
} as Order);
async function publish(...orders: Order[]) {
  await act(async () => state.ordersChanged?.({ docs: orders.map(o => ({ id: o.id, data: () => o })) }));
}
beforeEach(() => {
  vi.clearAllMocks();
  state.ordersChanged = null;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.history.replaceState(null, "", "/app/orders#order-pending_a");
  originalScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: state.scroll });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove();
  if (originalScroll) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", originalScroll);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

it("finds the linked order after the async list loads, without stealing focus on payment updates", async () => {
  await act(async () => root.render(createElement(OrdersPage)));
  expect(host.querySelector("#order-pending_a")).toBeNull();
  await publish(order("pending_a"), order("pending_b"));
  const card = host.querySelector<HTMLElement>("#order-pending_a")!;
  expect(document.activeElement).toBe(card);
  expect(state.scroll).toHaveBeenCalledTimes(1);
  expect(card.querySelector('a[href="/app/pay?order=pending_a"]')).not.toBeNull();
  const otherPay = host.querySelector<HTMLAnchorElement>('a[href="/app/pay?order=pending_b"]')!;
  otherPay.focus();
  await publish(order("pending_a", { paymentStatus: "paid" }), order("pending_b"));
  expect(document.activeElement).toBe(otherPay);
  expect(state.scroll).toHaveBeenCalledTimes(1);
  // Paying moves the card from the action group to the progress group.
  const paidCard = host.querySelector<HTMLElement>("#order-pending_a")!;
  expect(paidCard.textContent).toContain(t("es", "orders.paidConfirmed"));
  expect(paidCard.querySelector('a[href="/app/pay?order=pending_a"]')).toBeNull();
  await act(async () => {
    window.history.replaceState(null, "", "/app/orders#order-pending_b");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  expect(document.activeElement).toBe(host.querySelector("#order-pending_b"));
  expect(state.scroll).toHaveBeenCalledTimes(2);
});

it("resumes an unconfirmed delivery reservation without offering payment before its date is confirmed", async () => {
  await act(async () => root.render(createElement(OrdersPage)));
  await publish(order("pending_a", { fulfillment: "delivery" }));
  const card = host.querySelector<HTMLElement>("#order-pending_a")!;
  expect(document.activeElement).toBe(card);
  expect(card.textContent).toContain("Fecha de entrega por confirmar");
  expect(card.textContent).toContain("Todavía no envíes el pago.");
  expect(card.getAttribute("data-group")).toBe("progress");
  expect(card.querySelector('a[href^="/app/pay?"]')).toBeNull();
});

it("resumes a Zelle order at its receipt status without asking for a second payment", async () => {
  await act(async () => root.render(createElement(OrdersPage)));
  await publish(order("pending_a", { paymentMethod: "zelle", zelleProofUrl: "https://example.com/synthetic-proof" }));
  const card = host.querySelector<HTMLElement>("#order-pending_a")!;
  expect(document.activeElement).toBe(card);
  expect(card.textContent).toContain("Comprobante en revisión");
  expect(card.textContent).toContain("no hagas otra transferencia.");
  expect(card.getAttribute("data-group")).toBe("progress");
  expect(card.querySelector('a[href^="/app/pay?"]')).toBeNull();
});

it("still locates the order if it finished before the customer follows the reservation link", async () => {
  await act(async () => root.render(createElement(OrdersPage)));
  await publish(order("pending_a", { status: 4, paymentStatus: "paid" }));
  const card = host.querySelector<HTMLElement>("#order-pending_a")!;
  expect(document.activeElement).toBe(card);
  expect(card.textContent).toContain("TEST-pending_a");
  expect(card.querySelector('a[href^="/app/pay?"]')).toBeNull();
});
