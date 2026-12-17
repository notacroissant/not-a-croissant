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
    expect(summary).toContain("Horno · por preparar</h3><strong>0<span>u</span></strong>");
    expect(summary).toContain("Total previsto <b>30 u</b>");
    expect(summary).toContain("<b>30</b> por revisar");
    const partial = renderToStaticMarkup(<ProductionSummary production={production} complete={false} />);
    expect(partial).toContain("<strong>—<span>u</span></strong>");
    expect(partial).toContain("Total previsto <b>— u</b>");
    const unknown = renderToStaticMarkup(<ProductionSummary production={{ ...production, forecastQuantitiesComplete: false }} complete />);
    expect(unknown).toContain("<strong>0<span>u</span></strong>");
    expect(unknown).toContain("Total previsto <b>— u</b>");
  });
});
