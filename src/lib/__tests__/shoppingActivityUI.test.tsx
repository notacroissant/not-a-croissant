// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ getToken: vi.fn(async () => "admin") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => state }));
import ShoppingActivity from "@/components/admin/ShoppingActivity";
let host: HTMLDivElement, root: Root;
const onOrders = vi.fn(), onPayments = vi.fn();
const report = () => ({ generatedAt: Date.now(), limited: false, sessions: [{ id: "12345678-1234-4567-89ab-123456789abc", step: "payment", seenAt: Date.now(), source: "instagram", device: "mobile" }] });
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(report()))));
  onOrders.mockClear(); onPayments.mockClear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const render = async () => { await act(async () => root.render(createElement(ShoppingActivity, { onOrders, onPayments }))); };
it("labels anonymous payment activity accurately and links to operational orders", async () => {
  await render();
  expect(host.textContent).toContain("Visitante · 12345678"); expect(host.textContent).toContain("Pantalla de pago");
  expect(host.textContent).toContain("Abrir el pago no confirma un cobro"); expect(host.textContent).toContain("analítica aceptada");
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === "Ver pedidos recibidos")!.click());
  expect(onOrders).toHaveBeenCalledOnce();
  await act(async () => [...host.querySelectorAll("button")].find(b => b.textContent === "Revisar cobros")!.click());
  expect(onPayments).toHaveBeenCalledOnce();
});
it("refreshes without flashing loading; pauses hidden tabs and cleans up polling", async () => {
  await render();
  await act(async () => { vi.advanceTimersByTime(15_000); });
  expect(fetch).toHaveBeenCalledTimes(2); expect(host.textContent).not.toContain("Cargando");
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
  await act(async () => { vi.advanceTimersByTime(30_000); }); expect(fetch).toHaveBeenCalledTimes(2);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); }); expect(fetch).toHaveBeenCalledTimes(3);
});
it("shows refresh failure instead of zero or a falsely live count, then recovers", async () => {
  await render();
  vi.mocked(fetch).mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
  await act(async () => { vi.advanceTimersByTime(15_000); });
  expect(host.querySelector('[role="alert"]')).not.toBeNull(); expect(host.textContent).not.toContain("0 sesiones");
  expect(host.textContent).not.toContain("Visitante ·");
  await act(async () => host.querySelector("button")!.click());
  expect(host.querySelector('[role="alert"]')).toBeNull(); expect(host.textContent).toContain("Visitante ·");
});
it("expires old activity even if the server response becomes stale", async () => {
  const initial = report(); initial.sessions[0].seenAt -= 301_000;
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(initial)));
  await render(); expect(host.textContent).toContain("0 sesiones"); expect(host.textContent).not.toContain("Visitante ·");
  expect(host.textContent).toContain("Puede haber visitas sin analítica aceptada");
});
