import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { canMarkKitchenReady, compareKitchenPriority, needsKitchenAttention, productionFor } from "../kitchen";
import { readKitchenLocation } from "../kitchenNavigation";
import { kitchenDemo } from "../kitchenDemo";
import OrdersOverview from "@/components/kitchen/OrdersOverview";
import OrderActions from "@/components/kitchen/OrderActions";

const date = "2026-09-19";
const orders = kitchenDemo(date).orders;
describe("one workspace for pending orders", () => {
  it("opens pending orders by default while keeping explicit production and history links", () => {
    expect(readKitchenLocation("")).toMatchObject({ view: "orders", filter: "active" });
    expect(readKitchenLocation("?view=production").view).toBe("production");
    expect(readKitchenLocation("?view=orders&filter=done").filter).toBe("done");
  });
  it("prioritizes review and preparation while keeping delivered orders out of active work", () => {
    expect(orders.filter(o => o.date === date && needsKitchenAttention(o)).sort(compareKitchenPriority).map(o => o.orderNum)).toEqual(["DEMO-106", "DEMO-101", "DEMO-103", "DEMO-102", "DEMO-104"]);
    expect(needsKitchenAttention({ ...orders[0], stage: "excluded" })).toBe(false);
  });
  it("keeps delivered quantities in the compact planning summary", () => {
    const production = productionFor(orders, date);
    const html = renderToStaticMarkup(<OrdersOverview production={production} complete onReview={() => {}} />);
    expect(html).toContain("Total previsto · 180 u");
    expect(html).toContain("Total previsto · 48 u");
    expect(html).toContain("Horno · por preparar</span><strong>60 <small>u</small>");
    expect(production.rows.find(r => r.id === "cf:bake")?.ready).toBe(24);
  });
  it("offers the same ready action for approved baked and frozen orders, never for review", () => {
    for (const o of [orders[0], orders[2]]) {
      const html = renderToStaticMarkup(<OrderActions order={o} admin disabled={false} onReady={() => {}} onAdvance={() => {}} onUndo={() => {}} onReview={() => {}} />);
      expect(html).toContain("Marcar listo →");
      expect(canMarkKitchenReady(o)).toBe(true);
    }
    for (const o of [orders[3], orders[4], orders[5], { ...orders[0], paymentPending: true, paid: false, approved: false }, { ...orders[0], confirmed: false }]) expect(canMarkKitchenReady(o)).toBe(false);
  });
});
