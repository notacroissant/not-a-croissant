// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ getToken: vi.fn(async () => "admin") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => state }));
import { buildFunnelReport } from "../funnelReport";
import ConversionFunnel from "@/components/admin/ConversionFunnel";
let host: HTMLDivElement, root: Root;
const report = buildFunnelReport(30, Date.parse("2026-10-12T15:00:00Z"), [{ date: "2026-10-12", counts: { visit: 10, cart: 5, checkout: 4, order: 3, paid: 2 } }], "2026-10-12", []);
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(report))));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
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
