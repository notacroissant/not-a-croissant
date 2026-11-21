// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Order } from "../types";
const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ getToken: async () => "admin-token" }) }));
import OrderContactActions from "@/components/admin/OrderContactActions";
const order = { id: "one", orderNum: "NOT-1042", customerName: "Alex", customerPhone: "+12125550142", customerEmail: "alex@example.com", locale: "en", fulfillment: "pickup" } as Order;
const preview = { locale: "en", body: "Hi Alex, this is Not a Croissant. We're contacting you about pickup for your order NOT-1042.", phone: order.customerPhone, canSend: true, reason: "", previewKey: "a".repeat(64), threadId: "b".repeat(64) };
let host: HTMLDivElement, root: Root;
const button = (text: string) => [...host.querySelectorAll("button")].find(b => b.textContent === text);
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockReset().mockImplementation(async (_url, options) => Response.json(options.method === "POST" ? { ok: true, status: "queued", threadId: preview.threadId } : preview));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<OrderContactActions order={order} />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it("previews the customer's English message before sending and suppresses double clicks", async () => {
  expect(mocks.fetch).not.toHaveBeenCalled();
  await act(async () => button("Coordinar por WhatsApp")!.click());
  expect(host.textContent).toContain("English"); expect(host.querySelector('blockquote[lang="en"]')?.textContent).toBe(preview.body);
  expect(mocks.fetch.mock.calls.filter(([, o]) => o.method === "POST")).toHaveLength(0);
  await act(async () => { button("Enviar por WhatsApp")!.click(); button("Enviar por WhatsApp")!.click(); });
  const posts = mocks.fetch.mock.calls.filter(([, o]) => o.method === "POST"); expect(posts).toHaveLength(1);
  const payload = JSON.parse(posts[0][1].body); expect(payload).toMatchObject({ orderId: "one", previewKey: preview.previewKey });
  expect(payload).not.toHaveProperty("locale"); expect(payload).not.toHaveProperty("body");
  expect(host.textContent).toContain("Mensaje en cola"); expect(button("Enviar por WhatsApp")).toBeUndefined();
});
it("shows Spanish from the server and keeps call and email available when WhatsApp is blocked", async () => {
  mocks.fetch.mockResolvedValue(Response.json({ ...preview, locale: "es", body: "Hola, Alex. Somos Not a Croissant.", canSend: false, reason: "El cliente no aceptó WhatsApp." }));
  await act(async () => button("Coordinar por WhatsApp")!.click());
  expect(host.querySelector('blockquote[lang="es"]')?.textContent).toContain("Hola");
  expect(host.textContent).toContain("no aceptó"); expect(button("Enviar por WhatsApp")).toBeUndefined();
  expect(host.querySelector('a[href^="tel:"]')).not.toBeNull(); expect(host.querySelector('a[href^="mailto:"]')).not.toBeNull();
});
it.each(["unknown", "failed", "undelivered"])("does not call a %s send successful or retry it automatically", async status => {
  await act(async () => button("Coordinar por WhatsApp")!.click());
  mocks.fetch.mockResolvedValue(Response.json({ ok: true, status, threadId: preview.threadId }));
  await act(async () => button("Enviar por WhatsApp")!.click());
  expect(host.textContent).not.toContain("Mensaje enviado.");
  expect(button("Enviar por WhatsApp")).toBeUndefined(); expect(button("Actualizar estado")).toBeDefined();
  expect(mocks.fetch.mock.calls.filter(([, o]) => o.method === "POST")).toHaveLength(1);
});
