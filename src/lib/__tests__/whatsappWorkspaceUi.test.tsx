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
    const data = url.includes("/whatsapp/customer") ? { phone: thread.phone, candidates: [], selectedKey: null, selection: "none", profile: null, orders: [], summary: { count: 0, active: 0, dueCents: 0 }, limited: false } : init.method === "POST" ? { ok: true, status: "queued" } : url.includes("phone=") ? { threadId: id } : url.includes("thread=") ? { thread, messages: [{ id: "message", direction: "out", body: "Welcome", senderName: "Sofia", createdAt: Date.now(), status: "delivered" }], hasMore: false } : { config: { ready: true, phone: "+19144547959" }, threads: [thread], hasMore: false };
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
it("keeps chat available while the list stalls and recovers the list on reconnect", async () => {
  vi.useFakeTimers();
  try {
    const original = mocks.fetch.getMockImplementation()!;
    let stall = true;
    mocks.fetch.mockImplementation((url, options) => url === "/api/admin/whatsapp" && stall
      ? new Promise(() => {}) : original(url, options));
    await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
    expect(host.textContent).toContain("Welcome");
    await act(async () => vi.advanceTimersByTimeAsync(12001));
    expect(host.textContent).toContain("La conexión tardó demasiado");
    expect(host.textContent).not.toContain("Cargando conversaciones");
    stall = false;
    await act(async () => { window.dispatchEvent(new Event("online")); });
    expect(host.querySelector("aside")?.textContent).toContain("Customer");
    expect(host.textContent).not.toContain("La conexión tardó demasiado");
    expect(mocks.fetch.mock.calls.every(([, init]) => init.method !== "POST")).toBe(true);
  } finally { vi.useRealTimers(); }
});
it("recovers an interrupted reply without automatic resend, losing the draft or changing its request ID", async () => {
  vi.useFakeTimers();
  try {
    const original = mocks.fetch.getMockImplementation()!;
    const ids: string[] = [];
    mocks.fetch.mockImplementation((url, init) => {
      if (init.method === "POST") {
        ids.push(JSON.parse(init.body).requestId);
        if (ids.length === 1) return new Promise(() => {});
      }
      return original(url, init);
    });
    await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
    await click("Respuestas rápidas");
    await click("Saludo");
    const draft = host.querySelector("textarea")!.value;
    await click("Enviar respuesta");
    await act(async () => vi.advanceTimersByTimeAsync(25001));
    expect(host.textContent).toContain("Revisa el historial");
    expect(host.querySelector("textarea")?.value).toBe(draft);
    expect(host.querySelector("textarea")?.readOnly).toBe(false);
    await click("Actualizar");
    expect(ids).toHaveLength(1);
    await click("Enviar respuesta");
    expect(ids).toEqual([ids[0], ids[0]]);
    expect(host.querySelector("textarea")?.value).toBe("");
  } finally { vi.useRealTimers(); }
});
it("does not submit a late write when getting the session outlasts the timeout", async () => {
  vi.useFakeTimers();
  try {
    await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
    let finish!: (token: string) => void;
    mocks.getToken.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await click("Marcar resuelta");
    await act(async () => vi.advanceTimersByTimeAsync(25001));
    await act(async () => { finish("test-token"); });
    expect(mocks.fetch.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);
    expect(host.querySelector<HTMLButtonElement>('[aria-label="Volver a conversaciones"]')?.disabled).toBe(false);
  } finally { vi.useRealTimers(); }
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

const customerContext = () => ({ phone: "+19144547959", candidates: [{ key: "one", name: "Customer", email: "customer@example.test", phone: "+19144547959", kind: "account" }], selectedKey: "one", selection: "automatic", profile: { key: "one", name: "Customer", email: "customer@example.test", phone: "+19144547959", kind: "account", note: "Prefiere recogida por la tarde", badges: ["frecuente"], locale: "es", since: 1, deleted: false }, orders: [{ ...order, createdAt: 2 }, { ...order, id: "old-server-order", orderNum: "NAC-OLD", createdAt: 1, status: 4, paymentStatus: "paid", balanceDueCents: 0 }], summary: { count: 2, active: 1, dueCents: 3000 }, limited: false });
it("loads the customer automatically, opens server history and keeps the reply draft", async () => {
  const original = mocks.fetch.getMockImplementation()!, openOrder = vi.fn();
  mocks.fetch.mockImplementation(async (url: string, init: RequestInit) => url.includes("/whatsapp/customer") ? { ok: true, json: async () => customerContext() } : original(url, init));
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: openOrder })));
  expect(mocks.fetch.mock.calls.some(([url]) => url.includes("/whatsapp/customer?"))).toBe(true);
  await click("Respuestas rápidas"); await click("Saludo"); const draft = host.querySelector("textarea")?.value;
  await click("Ver perfil y pedidos del cliente");
  const dialog = host.querySelector("dialog[open]")!;
  expect(dialog.textContent).toContain("Prefiere recogida por la tarde"); expect(dialog.textContent).toContain("customer@example.test");
  expect(dialog.textContent).toContain("Coincidencia por teléfono"); expect(dialog.textContent).toContain("Por cobrar");
  const all = [...dialog.querySelectorAll("button")].find(b => b.textContent === "Todos")!;
  await act(async () => all.click());
  await click("Abrir pedido NAC-OLD");
  expect(openOrder).toHaveBeenCalledWith("old-server-order"); expect(host.querySelector("textarea")?.value).toBe(draft);
  expect(mocks.fetch.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);
});
it("asks which shared-number profile to use and never combines their orders", async () => {
  const original = mocks.fetch.getMockImplementation()!, fixture = customerContext(); let selected = false;
  const candidates = [fixture.candidates[0], { ...fixture.candidates[0], key: "two", name: "Other customer", email: "other@example.test" }];
  mocks.fetch.mockImplementation(async (url: string, init: RequestInit) => {
    if (!url.includes("/whatsapp/customer")) return original(url, init);
    if (init.method === "POST") { expect(JSON.parse(init.body as string).key).toBe("two"); selected = true; return { ok: true, json: async () => ({ ok: true }) }; }
    return { ok: true, json: async () => selected ? { ...fixture, candidates, selectedKey: "two", selection: "confirmed", profile: { ...fixture.profile, ...candidates[1] }, orders: [], summary: { count: 0, active: 0, dueCents: 0 } } : { ...fixture, candidates, selectedKey: null, selection: "none", profile: null, orders: [], summary: { count: 0, active: 0, dueCents: 0 } } };
  });
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  await click("Ver ficha del cliente"); expect(host.querySelector("dialog[open]")?.textContent).toContain("varias fichas");
  expect(host.querySelector("dialog[open]")?.textContent).not.toContain("NAC-1");
  await click("Elegir perfil de Other customer");
  expect(host.querySelector("dialog[open]")?.textContent).toContain("Perfil seleccionado por el equipo");
  expect(host.querySelector("dialog[open]")?.textContent).not.toContain("NAC-1");
  expect(mocks.fetch.mock.calls.filter(([url, init]) => init.method === "POST" && !url.includes("/customer"))).toHaveLength(0);
});
it("keeps messaging usable when the customer lookup fails and offers a retry", async () => {
  const original = mocks.fetch.getMockImplementation()!;
  mocks.fetch.mockImplementation(async (url: string, init: RequestInit) => url.includes("/whatsapp/customer") ? { ok: false, json: async () => ({ error: "No se pudo cargar la ficha" }) } : original(url, init));
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  await click("Ver ficha del cliente"); expect(host.querySelector("dialog[open]")?.textContent).toContain("Volver a cargar la ficha");
  await click("Cerrar panel"); await click("Respuestas rápidas"); await click("Saludo");
  expect(host.querySelector<HTMLButtonElement>('button[aria-label="Enviar respuesta"]')?.disabled).toBe(false);
});
it("refreshes linked-order customer context immediately on link, relink and unlink without losing the draft", async () => {
  const original = mocks.fetch.getMockImplementation()!, second = { ...order, id: "order-2", orderNum: "NAC-2", customerName: "Second customer" };
  let linked: string | null = null, finishSecond: (() => void) | undefined;
  mocks.fetch.mockImplementation(async (url: string, init: RequestInit) => {
    if (url.includes("/whatsapp/customer")) {
      if (!linked) return original(url, init);
      const current = linked, fixture = customerContext();
      if (current === second.id) await new Promise<void>(resolve => { finishSecond = resolve; });
      const selected = current === second.id ? second : order;
      return { ok: true, json: async () => ({ ...fixture, selectedKey: current, selection: "linked_order", linkedOrder: { id: current, orderNum: selected.orderNum }, profile: { ...fixture.profile, key: current, name: selected.customerName, email: `${current}@example.test` }, orders: [selected] }) };
    }
    if (init.method === "POST") {
      const body = JSON.parse(init.body as string);
      expect(["link", "unlink"]).toContain(body.action);
      linked = body.action === "link" ? body.orderId : null;
      return { ok: true, json: async () => ({ ok: true }) };
    }
    const response = await original(url, init), data = await response.json();
    const patch = (thread: object) => ({ ...thread, orderId: linked, orderNum: linked === second.id ? second.orderNum : linked ? order.orderNum : null });
    return { ok: true, json: async () => ({ ...data, ...(data.thread ? { thread: patch(data.thread) } : {}), ...(data.threads ? { threads: data.threads.map(patch) } : {}) }) };
  });
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order, second], onOpenOrder: vi.fn() })));
  await click("Respuestas rápidas"); await click("Saludo"); const draft = host.querySelector("textarea")?.value;
  await click("Ver perfil y pedidos del cliente"); expect(host.querySelector("dialog[open]")?.textContent).toContain("Todavía no encontramos una ficha");
  await click("Buscar y vincular un pedido"); await click("Vincular NAC-1");
  await click("Ver perfil y pedidos del cliente");
  expect(host.querySelector("dialog[open]")?.textContent).toContain("order-1@example.test");
  expect(host.querySelector("dialog[open]")?.textContent).toContain("Cliente del pedido NAC-1");
  await click("Cerrar panel"); await click("Ver pedido NAC-1"); await click("Cambiar pedido vinculado");
  const choice = [...host.querySelectorAll<HTMLButtonElement>('dialog[open] button[aria-pressed]')].find(b => b.textContent?.includes("NAC-2"))!;
  await act(async () => choice.click()); await click("Vincular NAC-2");
  await click("Ver perfil y pedidos del cliente");
  expect(host.querySelector("dialog[open]")?.textContent).not.toContain("order-1@example.test");
  expect(host.querySelector("dialog[open]")?.textContent).toContain("Buscando su ficha");
  await act(async () => finishSecond!());
  expect(host.querySelector("dialog[open]")?.textContent).toContain("order-2@example.test");
  expect(host.querySelector("dialog[open]")?.textContent).toContain("Cliente del pedido NAC-2");
  await click("Cerrar panel"); await click("Ver pedido NAC-2"); await click("Desvincular pedido");
  await click("Ver perfil y pedidos del cliente");
  expect(host.querySelector("dialog[open]")?.textContent).toContain("Todavía no encontramos una ficha");
  expect(host.querySelector("dialog[open]")?.textContent).not.toContain("order-2@example.test");
  await click("Cerrar panel"); expect(host.querySelector("textarea")?.value).toBe(draft);
});
it("labels a linked customer's different stored phone and explicitly shows a missing email", async () => {
  const original = mocks.fetch.getMockImplementation()!, fixture = customerContext();
  mocks.fetch.mockImplementation(async (url: string, init: RequestInit) => url.includes("/whatsapp/customer") ? { ok: true, json: async () => ({ ...fixture, selection: "linked_order", linkedOrder: { id: order.id, orderNum: order.orderNum }, profile: { ...fixture.profile, phone: "+12125550000", email: "" } }) } : original(url, init));
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  await click("Ver perfil y pedidos del cliente"); const text = host.querySelector("dialog[open]")?.textContent;
  expect(text).toContain("Cliente del pedido NAC-1"); expect(text).not.toContain("Coincidencia por teléfono");
  expect(text).toContain("Teléfono guardado"); expect(text).toContain("+12125550000"); expect(text).toContain("+19144547959");
  expect(text).toContain("EmailSin email registrado");
});
it("searches live-catalog replies across categories, uses the customer's language and only inserts an editable draft", async () => {
  const original = mocks.fetch.getMockImplementation()!, fixture = customerContext();
  mocks.fetch.mockImplementation(async (url: string, init: RequestInit) => {
    if (url === "/api/catalog") return { ok: true, json: async () => ({ productos: [{ id: "cf", nameEs: "Clásicas", nameEn: "Classics", priceCents: 3200, unit: "dozen", active: true, sortOrder: 0 }] }) };
    if (url.includes("/whatsapp/customer")) return { ok: true, json: async () => fixture };
    return original(url, init);
  });
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  await click("Respuestas rápidas");
  expect([...host.querySelectorAll("button")].find(b => b.textContent === "Español")?.getAttribute("aria-pressed")).toBe("true");
  await click("Saludo"); const before = host.querySelector("textarea")!.value;
  expect(before).toContain("¡Hola!");
  await click("Respuestas rápidas");
  const search = host.querySelector<HTMLInputElement>('[aria-label="Buscar respuestas rápidas"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "precio"); search.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(host.querySelector("dialog[open]")?.textContent).toContain("Clásicas: $32/docena");
  await click("Menú y precios");
  expect(host.querySelector("textarea")!.value).toBe(`${before}\n\nEstas son nuestras medialunas:\n\n• Clásicas: $32/docena\n\nLas opciones, la disponibilidad y el total final aparecen aquí:\nhttps://www.notacroissant.com/app?lang=es`);
  expect(host.querySelector("dialog[open]")).toBeNull();
  expect(mocks.fetch.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(0);
  await click("Respuestas rápidas"); await click("English"); await click("Cerrar panel"); await click("Respuestas rápidas");
  expect([...host.querySelectorAll("button")].find(b => b.textContent === "English")?.getAttribute("aria-pressed")).toBe("true");
  expect(host.querySelector('[aria-label="Saludo"]')?.textContent).toContain("Hi! Welcome");
});
it("keeps other replies usable if catalog lookup fails and can retry prices", async () => {
  const original = mocks.fetch.getMockImplementation()!; let available = false;
  mocks.fetch.mockImplementation(async (url: string, init: RequestInit) => url === "/api/catalog" ? { ok: available, json: async () => available ? { productos: [] } : { error: "unavailable" } } : original(url, init));
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  await click("Respuestas rápidas"); await click("Consultas");
  expect(host.querySelector<HTMLButtonElement>('[aria-label="Menú y precios"]')?.disabled).toBe(true);
  expect(host.querySelector<HTMLButtonElement>('[aria-label="Enlace para pedir"]')?.disabled).toBe(false);
  expect(host.querySelector("dialog[open]")?.textContent).toContain("No pudimos cargar los precios");
  available = true; await click("Reintentar catálogo");
  expect(host.querySelector<HTMLButtonElement>('[aria-label="Menú y precios"]')?.disabled).toBe(false);
  expect(host.querySelector("dialog[open]")?.textContent).not.toContain("No pudimos cargar los precios");
  expect(mocks.fetch.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(0);
});

it("edits the shared customer card in place, keeps its draft when closed and only patches changed fields", async () => {
  const original = mocks.fetch.getMockImplementation()!, fixture = customerContext();
  mocks.fetch.mockImplementation(async (url: string, init: RequestInit) => {
    if (url === "/api/admin/customer-meta") {
      const patch = JSON.parse(init.body as string);
      expect(patch).toEqual({ key: "one", email: "updated@example.test", note: "Llamar antes de salir" });
      fixture.profile.email = patch.email; fixture.profile.note = patch.note;
      return { ok: true, json: async () => ({ ok: true }) };
    }
    return url.includes("/whatsapp/customer") ? { ok: true, json: async () => fixture } : original(url, init);
  });
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  await click("Respuestas rápidas"); await click("Saludo"); const messageDraft = host.querySelector("textarea")!.value;
  await click("Ver ficha del cliente"); await click("Editar datos, nota y etiquetas");
  const edit = host.querySelector<HTMLFormElement>("dialog form")!;
  await act(async () => {
    const email = edit.querySelector<HTMLInputElement>('[type="email"]')!, note = edit.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(email, "updated@example.test"); email.dispatchEvent(new Event("input", { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(note, "Llamar antes de salir"); note.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await click("Cerrar panel"); await click("Ver ficha del cliente");
  expect(host.querySelector<HTMLInputElement>('dialog input[type="email"]')!.value).toBe("updated@example.test");
  expect(host.querySelector<HTMLTextAreaElement>("dialog textarea")!.value).toBe("Llamar antes de salir");
  await act(async () => host.querySelector("dialog form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(host.querySelector("dialog form")).toBeNull();
  expect(host.querySelector("dialog")!.textContent).toContain("updated@example.test");
  expect(host.querySelector("dialog")!.textContent).toContain("Llamar antes de salir");
  expect(host.querySelector("textarea")!.value).toBe(messageDraft);
  expect(mocks.fetch.mock.calls.filter(([url, init]) => init.method === "POST" && url.includes("/whatsapp"))).toHaveLength(0);
});

it("keeps failed customer edits available to retry without changing the conversation identity", async () => {
  const original = mocks.fetch.getMockImplementation()!, fixture = customerContext();
  mocks.fetch.mockImplementation(async (url: string, init: RequestInit) => url === "/api/admin/customer-meta" ? { ok: false, json: async () => ({ error: "No se pudo guardar la ficha" }) } : url.includes("/whatsapp/customer") ? { ok: true, json: async () => fixture } : original(url, init));
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  await click("Ver ficha del cliente"); await click("Editar datos, nota y etiquetas");
  await act(async () => {
    const note = host.querySelector<HTMLTextAreaElement>("dialog textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(note, "Conservar esta nota"); note.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => host.querySelector("dialog form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(host.querySelector("dialog")!.textContent).toContain("No se pudo guardar la ficha");
  expect(host.querySelector<HTMLTextAreaElement>("dialog textarea")!.value).toBe("Conservar esta nota");
  expect(host.querySelector<HTMLButtonElement>('dialog button[type="submit"]')!.disabled).toBe(false);
});

it("keeps the mobile conversation list mounted and only scrolls the message log", async () => {
  const query = new EventTarget() as EventTarget & { matches: boolean }; query.matches = true;
  vi.stubGlobal("matchMedia", () => query);
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: vi.fn() })));
  const list = host.querySelector("aside")!;
  expect(list).not.toBeNull(); expect(list.closest("[inert]")).not.toBeNull();
  expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
  expect(document.body.style.position).toBe("fixed");
  await act(async () => (document.body.querySelector('[aria-label="Respuestas rápidas"]') as HTMLButtonElement).click());
  await act(async () => (document.body.querySelector('[aria-label="Cerrar panel"]') as HTMLButtonElement).click());
  expect(document.body.style.position).toBe("fixed");
  await act(async () => (document.body.querySelector('[aria-label="Volver a conversaciones"]') as HTMLButtonElement).click());
  expect(host.querySelector("aside")).toBe(list); expect(list.closest("[inert]")).toBeNull();
  expect(document.body.style.position).toBe(""); expect(document.documentElement.style.overflow).toBe("");
});

it("opens payment tools directly and refreshes customer context after returning from the order", async () => {
  const openOrder = vi.fn(), props = { orders: [order], onOpenOrder: openOrder };
  await act(async () => root.render(createElement(WhatsAppInbox, { ...props, orderWorkspaceOpen: false })));
  await click("Ver pedido NAC-1"); await click("Pago y saldo");
  expect(openOrder).toHaveBeenCalledWith("order-1", "pago");
  await act(async () => root.render(createElement(WhatsAppInbox, { ...props, orderWorkspaceOpen: true })));
  const previous = mocks.fetch.mock.calls.filter(([url]) => url.includes("/whatsapp/customer")).length;
  await act(async () => root.render(createElement(WhatsAppInbox, { ...props, orderWorkspaceOpen: false })));
  expect(mocks.fetch.mock.calls.filter(([url]) => url.includes("/whatsapp/customer")).length).toBeGreaterThan(previous);
});

it("opens order editing directly without leaving the conversation", async () => {
  const openOrder = vi.fn();
  await act(async () => root.render(createElement(WhatsAppInbox, { orders: [order], onOpenOrder: openOrder })));
  await click("Ver pedido NAC-1"); await click("Editar pedido");
  expect(openOrder).toHaveBeenCalledWith("order-1", "editar");
  expect(host.querySelector("textarea")).not.toBeNull();
  expect(mocks.fetch.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);
});
