// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ getToken: vi.fn(async () => "admin") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => state }));
import ConversionFunnel from "@/components/admin/ConversionFunnel";
let host: HTMLDivElement, root: Root;
const report = { days: 30, from: "2026-09-13", to: "2026-10-12", trackingSince: "2026-10-12", totals: { visit: 10, cart: 5, checkout: 4, order: 3, paid: 2 }, sources: [], devices: [] };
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
