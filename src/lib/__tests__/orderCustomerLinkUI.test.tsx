// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import OrderCustomerLink from "@/components/admin/ManualOrderCustomerLink";
import type { Order } from "../types";

const m = vi.hoisted(() => ({ uid: "", token: vi.fn(async () => "admin-token"), copy: vi.fn(async (_url: string) => {}), share: vi.fn(async (_data: ShareData) => {}) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user: m.uid ? { uid: m.uid } : null, getToken: m.token }) }));
const order = { id: "manual-123", userId: "manual", source: "manual", orderNum: "NOT-123", customerEmail: "customer@example.com", customerName: "Customer", paymentStatus: "pending" } as Order;
const url = `https://www.notacroissant.com/complete-order?lang=en#manual-123.${"a".repeat(43)}`;
const response = () => new Response(JSON.stringify({ url, orderId: order.id, kind: "manual", expiresAt: Date.now() + 86_400_000, locale: "en" }));
let host: HTMLDivElement, root: Root, counter = 0;
beforeEach(() => {
  m.uid = `admin-${++counter}`; vi.clearAllMocks();
  m.token.mockResolvedValue("admin-token"); m.copy.mockResolvedValue(undefined); m.share.mockResolvedValue(undefined);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("navigator", { clipboard: { writeText: m.copy }, share: m.share });
  vi.stubGlobal("fetch", vi.fn(async () => response()));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const render = (value = order) => act(async () => root.render(createElement(OrderCustomerLink, { order: value })));
function button(label: string) { return [...host.querySelectorAll<HTMLButtonElement>("button")].find(b => b.textContent === label)!; }

it("shows two actions, creates once on double tap, and reuses the link when copying or reopening the order", async () => {
  await render();
  expect(button("Copiar enlace")).toBeTruthy(); expect(button("Enviar enlace")).toBeTruthy(); expect(fetch).not.toHaveBeenCalled();
  const copy = button("Copiar enlace");
  await act(async () => { copy.click(); copy.click(); });
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/admin/orders/customer-link", expect.objectContaining({ body: JSON.stringify({ orderId: order.id, replaceExisting: false }) }));
  expect(m.copy).toHaveBeenCalledExactlyOnceWith(url);
  await act(async () => button("Copiar enlace").click());
  expect(fetch).toHaveBeenCalledTimes(1); expect(m.copy).toHaveBeenCalledTimes(2);
  await act(async () => root.unmount()); root = createRoot(host); await render();
  await act(async () => button("Copiar enlace").click());
  expect(fetch).toHaveBeenCalledTimes(1); expect(m.copy).toHaveBeenCalledTimes(3);
});

it("prepares WhatsApp and email without sending any message or generating a new order", async () => {
  await render(); await act(async () => button("Enviar enlace").click());
  const whatsapp = host.querySelector<HTMLAnchorElement>('a[href^="https://wa.me/"]')!;
  const mail = host.querySelector<HTMLAnchorElement>('a[href^="mailto:"]')!;
  expect(new URL(whatsapp.href).searchParams.get("text")).toContain(url);
  expect(new URL(whatsapp.href).searchParams.get("text")).toContain("NOT-123");
  expect(decodeURIComponent(mail.href)).toContain("customer@example.com");
  expect(decodeURIComponent(mail.href)).toContain(url);
  expect(fetch).toHaveBeenCalledTimes(1); expect(m.share).not.toHaveBeenCalled();
  expect(host.textContent).toContain("no se envía automáticamente");
});

it("keeps the usable link selected when clipboard access is denied", async () => {
  m.copy.mockRejectedValueOnce(new DOMException("Blocked", "NotAllowedError"));
  await render(); await act(async () => button("Copiar enlace").click());
  const input = host.querySelector<HTMLInputElement>('input[readonly]')!;
  expect(input.value).toBe(url); expect(document.activeElement).toBe(input);
  expect(input.selectionEnd).toBe(url.length);
  expect(host.textContent).not.toContain("✓ Enlace copiado");
  expect(host.textContent).toContain("no permite copiar automáticamente");
});

it("does not pretend a cancelled native share was delivered", async () => {
  m.share.mockRejectedValueOnce(new DOMException("Cancelled", "AbortError"));
  await render(); await act(async () => button("Enviar enlace").click());
  await act(async () => button("Más opciones…").click());
  expect(m.share).toHaveBeenCalledTimes(1); expect(fetch).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.textContent).not.toContain("Enviado"); expect(button("Copiar enlace").disabled).toBe(false);
});

it("does not rotate an existing private link without confirmation", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ code: "LINK_EXISTS" }), { status: 409 }));
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  await render(); await act(async () => button("Copiar enlace").click());
  expect(m.copy).not.toHaveBeenCalled();
  await act(async () => button("Reemplazar enlace anterior").click());
  expect(confirm).toHaveBeenCalledTimes(1); expect(fetch).toHaveBeenCalledTimes(1);
  confirm.mockReturnValue(true);
  await act(async () => button("Reemplazar enlace anterior").click());
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[1][1]?.body))).toEqual({ orderId: order.id, replaceExisting: true });
  expect(m.copy).toHaveBeenCalledWith(url);
});

it("does not copy an external, malformed or wrong-order destination", async () => {
  vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ url: "https://example.com/private", orderId: "other", kind: "manual", expiresAt: null, locale: "en" })));
  await render(); await act(async () => button("Copiar enlace").click());
  expect(m.copy).not.toHaveBeenCalled(); expect(host.querySelector('[role="alert"]')?.textContent).toContain("enlace válido");
});

it("discards a late response when the administrator changes accounts", async () => {
  let finish!: (res: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await render(); await act(async () => button("Copiar enlace").click());
  m.uid = "another-admin"; await render();
  await act(async () => finish(response()));
  expect(m.copy).not.toHaveBeenCalled();
  await act(async () => button("Copiar enlace").click());
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("supports an account order without exposing private account access", async () => {
  const value = { ...order, source: "app", userId: "customer-one" } as Order;
  const account = `https://www.notacroissant.com/login?next=${encodeURIComponent(`/app/orders?order=${order.id}&lang=en`)}&lang=en`;
  vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ url: account, orderId: order.id, kind: "account", expiresAt: null, locale: "en" })));
  await render(value); await act(async () => button("Copiar enlace").click());
  expect(m.copy).toHaveBeenCalledWith(account);
  expect(host.textContent).toContain("entrar con la cuenta");
});

it("lets the admin add the email from the sharing section of an existing manual order", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ ok: true })));
  await render({ ...order, customerEmail: "" });
  await act(async () => button("Añadir correo de verificación").click());
  const input = host.querySelector<HTMLInputElement>('input[type="email"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "customer@example.com");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => input.form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/admin/orders/customer-link", expect.objectContaining({
    body: JSON.stringify({ orderId: order.id, action: "set-verification-email", previousEmail: "", email: "customer@example.com" }),
  }));
  expect(host.textContent).toContain("Correo de verificación guardado.");
  expect(m.copy).not.toHaveBeenCalled();
});
