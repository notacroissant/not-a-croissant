// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Profitability from "@/components/admin/accounting/Profitability";
import { demoAccounting, demoIngredientCatalog } from "@/components/admin/accounting/demo";
import type { Order } from "../types";

const { user } = vi.hoisted(() => ({ user: { getIdToken: async () => "fixture-only" } }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ user }) }));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const render = () => act(async () => {
  const orders = [{ paymentStatus: "paid", paidAt: Date.now(), paymentMethod: "cash", fulfillment: "pickup",
    totalCents: 3000, items: [{ productId: "cf", name: "Clásicas", unit: "dozen", qty: 1, lineTotalCents: 3000 }] }] as Order[];
  root.render(<Profitability orders={orders} partial={false} onCosts={vi.fn()} onExpenses={vi.fn()} />);
});
function response(path: string) {
  const ledger = demoAccounting();
  const invoice = ledger.invoiceDrafts![0].invoice;
  if (path.endsWith("ingredients")) return demoIngredientCatalog();
  if (path.endsWith("packaging")) return {
    complete: true, materials: [{ id: "box", name: "Caja" }],
    links: [{ sourceId: "demo-invoice", sourceType: "bill", lineIndex: 1, materialId: "box", unitsPerPurchaseUnit: 200 }],
    presentations: [{ id: "classic", name: "Caja clásica", pieces: 12, recipeId: "demo-recipe", lines: [{ materialId: "box", quantity: 1, per: "presentation" }] }],
  };
  return { ...ledger, bills: [{ id: "demo-invoice", invoice, direction: "payable" }] };
}
it("reads only on mount and lets the admin explicitly choose a recipe and package", async () => {
  const api = vi.fn(async (url: string, options: RequestInit) => {
    expect(options.method ?? "GET").toBe("GET");
    expect(options.body).toBeUndefined();
    expect(options.headers).toMatchObject({ Authorization: "Bearer fixture-only" });
    return { ok: true, json: async () => response(url) };
  });
  vi.stubGlobal("fetch", api);
  await render();
  expect(host.textContent).toContain("Falta costo");
  const select = host.querySelectorAll("select")[1];
  expect(select.options[1].disabled).toBe(false);
  await act(async () => { select.value = "classic"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(host.textContent).not.toContain("Falta costo");
  expect(host.textContent).toContain("Gastos fijos divididos");
  expect(api).toHaveBeenCalledTimes(3);
});
it("falls back to manual costs if packaging is unavailable", async () => {
  vi.stubGlobal("fetch", async (url: string) => ({ ok: !url.endsWith("packaging"), json: async () => response(url) }));
  await render();
  expect(host.textContent).toContain("importes manuales");
  expect(host.textContent).toContain("USD por unidad de Clásicas");
  expect(host.textContent).toContain("Falta costo");
});
it("does not present an empty book as a result after an error and can retry", async () => {
  vi.stubGlobal("fetch", async () => ({ ok: false }));
  await render();
  expect(host.querySelector('[role="alert"]')).toBeTruthy();
  expect(host.textContent).not.toContain("$0.00");
  vi.stubGlobal("fetch", async (url: string) => ({ ok: true, json: async () => response(url) }));
  await act(async () => host.querySelector("button")!.click());
  expect(host.textContent).toContain("Resultado estimado");
});
