// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ getToken: vi.fn(async () => "admin") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => state }));
import FunnelCampaigns from "@/components/admin/FunnelCampaigns";
import { emptyFunnel } from "../funnel";
const campaign = { id: "12345678-1234-4567-89ab-123456789abc", name: "Instagram · bio", source: "instagram" as const, landing: "/app" as const, createdAt: 1 };
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ campaign }), { status: 201 })));
  state.getToken.mockResolvedValue("admin");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function submit() {
  await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Crear enlace")!.click());
  await act(async () => {
    const input = host.querySelector("input")!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, campaign.name);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
}
it("creates an authenticated campaign and exposes a reusable canonical URL after saving", async () => {
  const onCreated = vi.fn(); await act(async () => root.render(createElement(FunnelCampaigns, { campaigns: [], onCreated })));
  await submit();
  const request = vi.mocked(fetch).mock.calls[0];
  expect(request[0]).toBe("/api/admin/analytics/campaigns");
  expect(JSON.parse(String(request[1]?.body))).toEqual({ name: campaign.name, source: "instagram", landing: "/app" });
  expect(request[1]?.headers).toMatchObject({ Authorization: "Bearer admin" });
  expect(onCreated).toHaveBeenCalledWith(campaign);
  expect((host.querySelector("input[readonly]") as HTMLInputElement).value).toBe(`https://www.notacroissant.com/app?utm_source=instagram&utm_campaign=${campaign.id}&lang=es`);
});
it("keeps failed creation out of the results and leaves the form retryable", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ error: "Sin permiso" }), { status: 403 }));
  const onCreated = vi.fn(); await act(async () => root.render(createElement(FunnelCampaigns, { campaigns: [], onCreated })));
  await submit(); expect(onCreated).not.toHaveBeenCalled(); expect(host.querySelector('[role="alert"]')?.textContent).toBe("Sin permiso");
  expect(host.querySelector('button[type="submit"]')?.hasAttribute("disabled")).toBe(false); expect(host.querySelector("input[readonly]")).toBeNull();
});
it("provides a selectable link if the clipboard is unavailable without creating a new campaign", async () => {
  await act(async () => root.render(createElement(FunnelCampaigns, { campaigns: [{ ...campaign, counts: emptyFunnel(), previousCounts: emptyFunnel() }], onCreated: vi.fn() })));
  await act(async () => host.querySelector('button[aria-label="Copiar enlace de Instagram · bio"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  expect(host.textContent).toContain("Selecciona y copia"); expect(host.querySelector("input[readonly]")).not.toBeNull(); expect(fetch).not.toHaveBeenCalled();
});

it("changes the link language while preserving the registered campaign and canonical origin", async () => {
  await act(async () => root.render(createElement(FunnelCampaigns, { campaigns: [{ ...campaign, counts: emptyFunnel(), previousCounts: emptyFunnel() }], onCreated: vi.fn() })));
  await act(async () => host.querySelector('button[aria-label="Copiar enlace de Instagram · bio"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  const select = [...host.querySelectorAll("label")].find(label => label.textContent?.startsWith("Idioma del enlace"))!.querySelector("select")!;
  await act(async () => { select.value = "en"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  const link = new URL((host.querySelector("input[readonly]") as HTMLInputElement).value);
  expect(link.origin).toBe("https://www.notacroissant.com");
  expect(link.pathname).toBe("/app");
  expect(link.searchParams.get("lang")).toBe("en");
  expect(link.searchParams.get("utm_campaign")).toBe(campaign.id);
  expect(link.searchParams.get("utm_source")).toBe("instagram");
  expect(fetch).not.toHaveBeenCalled();
});

it("filters saved campaigns locally and restores the list without inventing new campaigns", async () => {
  const campaigns = [
    { ...campaign, counts: { ...emptyFunnel(), visit: 4 }, previousCounts: emptyFunnel() },
    { ...campaign, id: "12345678-1234-4567-89ab-123456789abd", name: "Marketplace · Sofía", source: "facebook" as const, counts: { ...emptyFunnel(), visit: 10 }, previousCounts: emptyFunnel() },
  ];
  await act(async () => root.render(createElement(FunnelCampaigns, { campaigns, onCreated: vi.fn() })));
  const input = host.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "sofia");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(host.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(host.querySelector("tbody")!.textContent).toContain("Marketplace · Sofía");
  const filter = [...host.querySelectorAll("label")].find(label => label.textContent?.startsWith("Filtrar por canal"))!.querySelector("select")!;
  await act(async () => { filter.value = "instagram"; filter.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(host.textContent).toContain("No hay campañas que coincidan");
  await act(async () => [...host.querySelectorAll("button")].find(button => button.textContent === "Quitar filtros")!.click());
  expect(host.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(fetch).not.toHaveBeenCalled();
});

it("renders campaign names as text and does not create links or issue requests on mount", async () => {
  const name = '<img src=x onerror="alert(1)">';
  await act(async () => root.render(createElement(FunnelCampaigns, { campaigns: [{ ...campaign, name, counts: emptyFunnel(), previousCounts: emptyFunnel() }], onCreated: vi.fn() })));
  expect(host.querySelector("img")).toBeNull();
  expect(host.querySelector("tbody")!.textContent).toContain(name);
  expect(host.querySelector("input[readonly]")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});
