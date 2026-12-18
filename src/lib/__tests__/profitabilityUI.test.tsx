// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Profitability, { ProfitReport } from "@/components/admin/accounting/Profitability";
import { demoAccounting, demoIngredientCatalog } from "@/components/admin/accounting/demo";
import type { Order } from "../types";
import { emptyValues } from "../productCosts";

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
it("uses saved tier costs and only persists the private draft on explicit save", async () => {
  const profile = { base: "classic", version: 3, values: { ...emptyValues(),
    white: 1, whiteLb: 1, brown: 1, brownLb: 1, whiteG: 100, brownG: 100, syrupYield: 4 } };
  const writes: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (init.method === "POST") {
      writes.push(JSON.parse(String(init.body)));
      return { ok: true, json: async () => ({ version: 4 }) };
    }
    return { ok: true, json: async () => url.endsWith("ingredients") ? { ...response(url), profile } : response(url) };
  });
  await render();
  expect(host.textContent).toContain("Automático por tarifa");
  expect(host.textContent).toContain("Todos los productos tienen costo.");
  const input = host.querySelector<HTMLInputElement>('input[name="delivery"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "3,50");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(writes).toHaveLength(0);
  await act(async () => Array.from(host.querySelectorAll("button")).find(b => b.textContent === "Guardar costos")!.click());
  expect(writes).toEqual([{ ...profile, action: "profitSettings", values: { ...profile.values, delivery: 3.5 } }]);
  expect(host.textContent).toContain("Costos guardados");
});
it("falls back to manual costs if packaging is unavailable", async () => {
  vi.stubGlobal("fetch", async (url: string) => ({ ok: !url.endsWith("packaging"), json: async () => response(url) }));
  await render();
  expect(host.textContent).toContain("importes manuales");
  expect(host.textContent).toContain("USD por unidad de Clásicas");
  expect(host.textContent).toContain("Falta costo");
});
it("shows dated orders while the ledger is pending and opens the correct payment without syncing", async () => {
  const ledger = demoAccounting();
  ledger.config.lastSyncAt = 0;
  ledger.complete = false;
  ledger.entries = [];
  const onOpenPayment = vi.fn(), onExpenses = vi.fn(), api = vi.fn();
  vi.stubGlobal("fetch", api);
  const paid = { id: "a", orderNum: "DEMO-1", paidAt: Date.now(), totalCents: 3000, paymentStatus: "paid", fulfillment: "pickup", paymentMethod: "cash" } as Order;
  const orders = [paid, { ...paid, id: "b", orderNum: "DEMO-2", paidAt: null }];
  const report = () => <ProfitReport sources={{ ledger, ingredients: null, packaging: null }} orders={orders}
    partial={false} onExpenses={onExpenses} onOpenPayment={onOpenPayment} onCosts={vi.fn()} />;
  await act(async () => root.render(report()));
  expect(host.textContent).toContain("Falta importar");
  expect(host.textContent).not.toContain("Sin ingresos ni gastos");
  expect(host.querySelector('[aria-label="Cobros de pedidos"]')?.textContent).toContain("$30.00");
  const button = (name: string) => Array.from(host.querySelectorAll("button")).find(b => b.textContent === name)!;
  await act(async () => { button("Revisar cobro").click(); button("Abrir Gastos").click(); });
  expect(onOpenPayment).toHaveBeenCalledWith("b");
  expect(onExpenses).toHaveBeenCalledOnce();
  expect(api).not.toHaveBeenCalled();
});
it("lists blocking issues while keeping the result pending even when some income was imported", async () => {
  const ledger = demoAccounting();
  ledger.issues = [{ id: "test", blocking: true, message: "Verificar el comprobante" }];
  await act(async () => root.render(<ProfitReport sources={{ ledger, ingredients: null, packaging: null }} orders={[]}
    partial={false} onExpenses={vi.fn()} onCosts={vi.fn()} />));
  expect(host.textContent).toContain("Verificar el comprobante");
  expect(host.textContent).toContain("Resultado pendiente de verificar");
  expect(host.textContent).toContain("Ingresos registrados · parcial");
  expect(host.textContent).not.toContain("Falta importar");
});
it("separates outstanding balances, commission-only books and provisional results", async () => {
  const ledger = demoAccounting();
  ledger.entries = ledger.entries.filter(e => e.id === "demo-stripe");
  ledger.issues = [{ id: "unresolved", message: "Fecha pendiente", blocking: true }];
  const onOpenPayment = vi.fn();
  const orders = [{ id: "p", orderNum: "NAC-EXAMPLE", customerName: "Mayorista", paymentStatus: "pending",
    status: 4, totalCents: 10200 }] as Order[];
  await act(async () => root.render(<ProfitReport sources={{ ledger, ingredients: null, packaging: null }} orders={orders}
    partial={false} onOpenPayment={onOpenPayment} onExpenses={vi.fn()} onCosts={vi.fn()} />));
  expect(host.textContent).toContain("Solo hay comisiones");
  expect(host.textContent).toContain("Diferencia provisional");
  expect(host.textContent).toContain("$1,924.30");
  expect(host.textContent).not.toContain("Margen estimado");
  const balance = host.querySelector('[aria-label="Saldo de pedidos"]')!;
  expect(balance.textContent).toContain("Entregados (1) · $102.00");
  await act(async () => balance.querySelector("button")!.click());
  expect(onOpenPayment).toHaveBeenCalledWith("p");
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
