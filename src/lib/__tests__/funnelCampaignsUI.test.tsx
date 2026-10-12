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
  expect((host.querySelector("input[readonly]") as HTMLInputElement).value).toBe(`https://www.notacroissant.com/app?utm_source=instagram&utm_campaign=${campaign.id}`);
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
