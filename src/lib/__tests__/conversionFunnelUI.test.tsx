// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ getToken: vi.fn(async () => "admin") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => state }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import { buildFunnelReport } from "../funnelReport";
import ConversionFunnel from "@/components/admin/ConversionFunnel";
let host: HTMLDivElement, root: Root;
const report = buildFunnelReport(30, Date.parse("2026-10-12T15:00:00Z"), [{ date: "2026-10-12", counts: { visit: 10, cart: 5, checkout: 4, order: 3, paid: 2 } }], "2026-10-12", []);
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(report))));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const button = (label: string) => [...host.querySelectorAll("button")].find(button => button.textContent === label)!;
it("shows measured conversion and incomplete stages with explicit cohort attribution", async () => {
  await act(async () => root.render(createElement(ConversionFunnel)));
  expect(host.textContent).toContain("20%"); expect(host.textContent).toContain("5 sin avanzar todavía");
  expect(host.textContent).toContain("día de inicio de su visita"); expect(host.textContent).toContain("datos desde 2026-10-12");
  expect(host.querySelectorAll("ol li")).toHaveLength(5);
});
it("shows a failed report as unavailable, never as zero visits, and lets the team retry", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
  await act(async () => root.render(createElement(ConversionFunnel)));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("No pudimos cargar");
  expect(host.textContent).not.toContain("Todavía no hay visitas");
  const refresh = [...host.querySelectorAll("button")].find(button => button.textContent === "Actualizar")!;
  await act(async () => refresh.click()); expect(host.textContent).toContain("20%");
});

it("does not imply growth before history exists, and exposes the consent coverage limitation", async () => {
  await act(async () => root.render(createElement(ConversionFunnel)));
  expect(host.textContent).toContain("Aún sin período anterior comparable");
  expect(host.textContent).toContain("no calcula cuántas personas aceptan o rechazan");
  expect(host.textContent).toContain("Sin datos");
  expect(host.querySelectorAll("svg circle")).toHaveLength(1);
  const today = [...host.querySelectorAll("button")].find(button => button.textContent === "Hoy")!;
  await act(async () => today.click());
  expect(vi.mocked(fetch).mock.calls.at(-1)?.[0]).toBe("/api/admin/analytics/funnel?days=1");
});
it("changes chart metric without refetching and blocks exports when a report is unavailable", async () => {
  await act(async () => root.render(createElement(ConversionFunnel)));
  const paid = [...host.querySelectorAll("button")].find(button => button.textContent === "Con pago")!;
  await act(async () => paid.click());
  expect(host.querySelector('svg[role="img"]')?.getAttribute("aria-label")).toContain("Con pago por día");
  expect(fetch).toHaveBeenCalledTimes(1);
  vi.mocked(fetch).mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
  await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "7 días")!.click());
  expect([...host.querySelectorAll("button")].find(button => button.textContent === "Exportar CSV")?.disabled).toBe(true);
  expect(host.textContent).not.toContain("20%");
});

it("separates identifiable assistant sessions without counting ordinary Google visits", async () => {
  const reportWithAi = buildFunnelReport(30, Date.parse("2026-10-12T15:00:00Z"), [{ date: "2026-10-12",
    counts: { visit: 7 }, sources: { google: { visit: 4 }, chatgpt: { visit: 2 }, gemini: { visit: 1 } } }], "2026-10-12", []);
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify(reportWithAi)));
  await act(async () => root.render(createElement(ConversionFunnel)));
  await act(async () => button("Canales").click());
  expect(host.textContent).toContain("3 sesiones identificadas");
  expect(host.textContent).toContain("ChatGPT");
  expect(host.textContent).toContain("Gemini");
});

it("keeps campaign drafts when changing views and the selected reporting period", async () => {
  await act(async () => root.render(createElement(ConversionFunnel)));
  expect([...host.querySelectorAll('nav[aria-label="Vistas de analítica"] button')].map(item => item.textContent)).toEqual(["Resumen", "Canales", "Campañas", "Actividad reciente"]);
  await act(async () => button("Campañas").click());
  await act(async () => button("Crear enlace").click());
  const input = host.querySelector('input[placeholder="Instagram · bio de octubre"]') as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Marketplace · Sofía");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => button("Canales").click());
  await act(async () => button("Campañas").click());
  expect(input.value).toBe("Marketplace · Sofía");
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => button("7 días").click());
  expect(input.value).toBe("Marketplace · Sofía");
  expect(button("Campañas").getAttribute("aria-current")).toBe("page");
  expect(button("7 días").getAttribute("aria-pressed")).toBe("true");
  expect(vi.mocked(fetch).mock.calls.at(-1)?.[0]).toBe("/api/admin/analytics/funnel?days=7");
});

it("loads recent activity only in its view and stops polling when leaving it", async () => {
  vi.useFakeTimers();
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  vi.mocked(fetch).mockImplementation(async url => new Response(JSON.stringify(String(url).endsWith("/activity") ? { generatedAt: Date.now(), limited: false, sessions: [] } : report)));
  const onOrders = vi.fn(), onPayments = vi.fn();
  await act(async () => root.render(createElement(ConversionFunnel, { onOrders, onPayments })));
  await act(async () => { vi.advanceTimersByTime(30_000); });
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => button("Actividad reciente").click());
  expect(vi.mocked(fetch).mock.calls.at(-1)?.[0]).toBe("/api/admin/analytics/activity");
  expect(host.querySelector('[aria-label="Período de medición"]')).toBeNull();
  await act(async () => button("Ver pedidos recibidos").click());
  await act(async () => button("Revisar cobros").click());
  expect(onOrders).toHaveBeenCalledOnce(); expect(onPayments).toHaveBeenCalledOnce();
  await act(async () => { vi.advanceTimersByTime(15_000); });
  expect(fetch).toHaveBeenCalledTimes(3);
  await act(async () => button("Resumen").click());
  await act(async () => { vi.advanceTimersByTime(30_000); });
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(button("30 días").getAttribute("aria-pressed")).toBe("true");
});

it("keeps recent activity usable when the aggregate report is unavailable", async () => {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  vi.mocked(fetch).mockImplementation(async url => String(url).endsWith("/activity")
    ? new Response(JSON.stringify({ generatedAt: Date.now(), limited: false, sessions: [] }))
    : new Response("unavailable", { status: 503 }));
  await act(async () => root.render(createElement(ConversionFunnel)));
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  await act(async () => button("Actividad reciente").click());
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.textContent).toContain("No hay actividad reciente registrada");
  expect(host.textContent).toContain("Puede haber visitas sin analítica aceptada");
});

it("keeps money in the sales report with an explicit navigation action", async () => {
  const onSales = vi.fn();
  await act(async () => root.render(createElement(ConversionFunnel, { onSales })));
  await act(async () => button("Ver ingresos en Ventas ↗").click());
  expect(onSales).toHaveBeenCalledOnce();
  expect(host.textContent).toContain("no son personas únicas ni cantidad de pedidos");
  expect(host.textContent).toContain("aquí no se calcula rentabilidad publicitaria");
});
