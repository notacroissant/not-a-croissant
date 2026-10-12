// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import CouponsTab from "@/components/admin/CouponsTab";
const coupon = { code: "TEAM5", type: "fixed" as const, value: 500, active: false, minCents: 3000, usageLimit: 10, usedCount: 0, createdAt: 1, expiresAt: null, partner: "Team" };
const actions = { list: vi.fn(async () => [coupon]), save: vi.fn(async () => true), remove: vi.fn(async () => true) };
const writeText = vi.fn(async (_value: string) => {});
let host: HTMLDivElement, root: Root;
beforeEach(async () => {
  vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(createElement(CouponsTab, { actions })));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function click(label: string) { const button = [...host.querySelectorAll("button")].find(b => b.textContent === label)!; expect(button).toBeTruthy(); await act(async () => button.click()); }
it("copies the public link without activating or editing a paused offer", async () => {
  await click("Copiar enlace"); expect(writeText).toHaveBeenLastCalledWith("https://www.notacroissant.com/promo/TEAM5");
  expect(actions.save).not.toHaveBeenCalled(); expect(actions.remove).not.toHaveBeenCalled(); expect(host.textContent).toContain("Enlace de TEAM5 copiado");
});
it("keeps code-only copying and includes the link in shared text", async () => {
  await click("Copiar código"); expect(writeText).toHaveBeenLastCalledWith("TEAM5");
  await click("Copiar texto para compartir"); expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("https://www.notacroissant.com/promo/TEAM5"));
});
it("shows a usable fallback URL when clipboard access is denied", async () => {
  writeText.mockRejectedValueOnce(new Error("Denied")); await click("Copiar enlace");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("https://www.notacroissant.com/promo/TEAM5");
  expect(host.querySelector('[role="status"]')).toBeNull();
});
