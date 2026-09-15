import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ProductionTable from "@/components/kitchen/ProductionTable";
import ProductionSummary from "@/components/kitchen/ProductionSummary";
import { kitchenConfig, productionFor, toKitchenOrder } from "../kitchen";
import type { Order } from "../types";

describe("production planning before confirmation", () => {
  it("renders requested products and 30 planned units even when none are confirmed", () => {
    const date = "2026-09-19";
    const order = { id: "demo", status: 0, pickupDate: date, confirmedDate: null, paymentStatus: "pending", items: [{ productId: "cf", name: "Clásicas", unit: "dozen", qty: 2.5 }] } as Order;
    const production = productionFor([toKitchenOrder(order, {}, kitchenConfig(), "", "v1", "demo", false)], date);
    const table = renderToStaticMarkup(<ProductionTable rows={production.plannedRows} />);
    expect(table).toContain("Clásicas");
    expect(table).toContain("Total previsto");
    expect(table).toContain("Por revisar");
    expect(table).toContain('<td><b>30</b>');
    expect(table).toContain('<td class="production-review-cell">30</td>');
    const summary = renderToStaticMarkup(<ProductionSummary production={production} complete />);
    expect(summary).toContain("Horno · total previsto");
    expect(summary).toContain('<strong>30<span>u</span></strong>');
    expect(summary).toContain("prepara los confirmados");
  });
});
