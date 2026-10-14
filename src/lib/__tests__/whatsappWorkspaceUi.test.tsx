// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import WhatsAppInbox from "@/components/admin/WhatsAppInbox";
import type { Order } from "../types";
const mocks = vi.hoisted(() => ({ getToken: vi.fn(async () => "test-token"), fetch: vi.fn() }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: { uid: "staff", displayName: "Will" }, profile: { name: "Will" }, getToken: mocks.getToken }) }));
vi.mock("@/components/portal/PushToggle", () => ({ default: () => null }));
const id = "a".repeat(64);
it("identifies automatic order messages, displays delivery history and keeps uncertain sends blocked", async () => {
  const original = mocks.fetch.getMockImplementation()!;
  mocks.fetch.mockImplementation(async (url: string, init: RequestInit) => {
    const response = await original(url, init), data = await response.json();
    if (data.messages) { data.thread.sendingId = "auto_test"; data.messages = [{ id: "auto_test", direction: "out", automatic: true, senderName: "NOT · Automático", orderNum: "NAC-1", body: "Order update", createdAt: Date.now(), status: "unknown", errorCode: 63016, statusHistory: [{ status: "sending", at: Date.now(), source: "application" }, { status: "unknown", at: Date.now(), errorCode: 63016, source: "provider-response" }] }]; }
    return { ok: true, json: async () => data };
  });
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  expect(host.textContent).toContain("Avisos automáticos de pedidos desactivados");
  expect(host.textContent).toContain("NOT · Automático"); expect(host.textContent).toContain("Historial de entrega");
  expect(host.textContent).toContain("Error de Twilio: 63016"); expect(host.textContent).toContain("Envío por revisar");
  expect(host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
});


const order = { id: "order-1", orderNum: "NAC-1", customerName: "Customer", customerPhone: "9144547959", totalCents: 3000, balanceDueCents: 500, status: 0, paymentStatus: "pending", confirmedDate: null, items: [], fulfillment: "pickup" } as unknown as Order;
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", mocks.fetch);
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.scrollTo = vi.fn();
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
  window.history.replaceState(null, "", "/app/admin?s=whatsapp&phone=%2B19144547959&order=order-1");
  mocks.fetch.mockReset();
  const thread = { id, name: "Customer", phone: "+19144547959", assignedUid: "staff", assignedName: "Will", lastInboundAt: Date.now(), lastInboundSid: "incoming", status: "open", unread: 1, updatedAt: Date.now(), preview: "Hello", orderId: "order-1", orderNum: "NAC-1" };
  mocks.fetch.mockImplementation(async (url: string, init: RequestInit) => {
    const data = init.method === "POST" ? { ok: true, status: "queued" } : url.includes("phone=") ? { threadId: id } : url.includes("thread=") ? { thread, messages: [{ id: "message", direction: "out", body: "Welcome", senderName: "Sofia", createdAt: Date.now(), status: "delivered" }], hasMore: false } : { config: { ready: true, phone: "+19144547959" }, threads: [thread], hasMore: false };
    return { ok: true, json: async () => data };
  });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const click = async (label: string) => {
  const button = [...host.querySelectorAll("button")].find(b => (b.getAttribute("aria-label") || b.textContent) === label);
  expect(button).toBeTruthy();
  await act(async () => button!.click());
};
it("opens the existing order conversation, identifies the agent and preserves the chat while managing an order", async () => {
  const openOrder = vi.fn();
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: openOrder })));
  expect(host.textContent).not.toContain("Incluir firma");
  expect(host.textContent).toContain("Will (tú)");
  expect(host.textContent).toContain("Sofia · NOT");
  await click("Ver pedido NAC-1");
  expect(host.querySelector("dialog[open]")?.textContent).toContain("Saldo: $5.00");
  expect(host.querySelector("dialog[open]")?.textContent).toContain("Recibido");
  await click("Gestionar pedido");
  expect(openOrder).toHaveBeenCalledWith("order-1");
  await click("Respuestas rápidas");
  await click("Resumen del pedido");
  expect(host.querySelector("textarea")?.value).toContain("Date pending confirmation");
  expect(mocks.fetch.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);
  await click("Enviar respuesta");
  const post = mocks.fetch.mock.calls.find(([, init]) => init.method === "POST");
  expect(JSON.parse(post![1].body as string)).toMatchObject({ action: "reply", threadId: id });
});
it("does not blank an already selected conversation when it is clicked again", async () => {
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  const row = [...host.querySelectorAll("aside button")].find(b => b.textContent?.includes("Customer"));
  await act(async () => (row as HTMLButtonElement).click());
  expect(host.textContent).not.toContain("Incluir firma");
  expect(host.textContent).toContain("Will (tú)");
  expect(host.querySelector("textarea")).not.toBeNull();
});

it("tracks the visible mobile viewport as the keyboard opens and cleans up listeners", async () => {
  const visual = new EventTarget() as EventTarget & { height: number; offsetTop: number };
  visual.height = 740; visual.offsetTop = 0;
  vi.stubGlobal("visualViewport", visual);
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  const workspace = host.querySelector<HTMLElement>('[style*="--wa-viewport-height"]');
  expect(workspace?.style.getPropertyValue("--wa-viewport-height")).toBe("740px");
  await act(async () => { visual.height = 360; visual.offsetTop = 20; visual.dispatchEvent(new Event("resize")); });
  expect(workspace?.style.getPropertyValue("--wa-viewport-height")).toBe("360px");
  expect(workspace?.style.getPropertyValue("--wa-viewport-top")).toBe("20px");
  expect(host.querySelector("dialog[open]")).toBeNull();
  expect([...host.querySelectorAll("details")].filter(d => d.open)).toHaveLength(0);
});

it("portals the mobile conversation outside the scrolling panel and keeps send beside the input", async () => {
  const query = new EventTarget() as EventTarget & { matches: boolean };
  query.matches = true;
  vi.stubGlobal("matchMedia", () => query);
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  const textarea = document.body.querySelector("textarea")!;
  expect(host.contains(textarea)).toBe(false);
  expect(textarea.parentElement?.querySelector('button[aria-label="Enviar respuesta"]')).not.toBeNull();
  const actions = document.body.querySelector('[aria-label="Acciones de atención"]')!;
  expect(actions.closest("details")).toBeNull();
  expect(actions.querySelector('[aria-label="Marcar resuelta"]')).not.toBeNull();
  await act(async () => { query.matches = false; query.dispatchEvent(new Event("change")); });
  expect(host.querySelector("textarea")).not.toBeNull();
});

it("opens order tools separately, preserves the draft and returns to composing after a quick reply", async () => {
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  expect(host.querySelector('[aria-label="Buscar pedido para vincular"]')).toBeNull();
  await click("Respuestas rápidas");
  expect(host.querySelector("dialog[open]")).not.toBeNull();
  await click("Saludo");
  const draft = host.querySelector("textarea")?.value;
  expect(draft).toContain("Welcome to Not a Croissant");
  expect(host.querySelector("dialog[open]")).toBeNull();
  await click("Ver pedido NAC-1");
  await click("Cambiar pedido vinculado");
  expect(host.querySelector('[aria-label="Buscar pedido para vincular"]')?.closest("dialog")).not.toBeNull();
  await click("Cerrar panel");
  expect(host.querySelector("textarea")?.value).toBe(draft);
  expect(mocks.fetch.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);
});
it("keeps release in details and exposes the current owner", async () => {
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  await click("Detalles y acciones");
  expect(host.querySelector("dialog[open]")?.textContent).toContain("Will (tú)");
  expect(host.querySelector("dialog[open]")?.textContent).toContain("Liberar conversación");
  await act(async () => host.querySelector("dialog")!.dispatchEvent(new Event("cancel", { bubbles: true, cancelable: true })));
  expect(host.querySelector("dialog[open]")).toBeNull();
});
