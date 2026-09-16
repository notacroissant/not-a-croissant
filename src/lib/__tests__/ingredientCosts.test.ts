import { describe, expect, it } from "vitest";
import { blankInvoice } from "../purchaseInvoice";
import { ingredientCost, ingredientHistory, invoiceCostSources, type IngredientLink } from "../ingredientCosts";
import type { AccountingData } from "../accounting";
const invoice = (quantity = 1, amountCents = 2300) => ({ ...blankInvoice(), date: "2026-06-18", supplier: "Example", items: [{ description: "Flour", quantity, unit: "bag", unitPriceCents: amountCents / quantity, amountCents }] });
describe("invoice-backed ingredient costs", () => {
  it("converts purchased bags without confusing their weight with quantity", () => {
    const one = ingredientCost(invoice(), 0, 50, "lb", "g"), two = ingredientCost(invoice(2, 4600), 0, 50, "lb", "g");
    expect(one.totalBase).toBeCloseTo(22679.6185, 5); expect(one.centsPerBase).toBeCloseTo(2300 / 22679.6185, 10); expect(two.centsPerBase).toBe(one.centsPerBase);
  });
  it("handles US gallons, dozens and multi-pack contents without rounding cents per base unit", () => {
    expect(ingredientCost(invoice(1, 313), 0, 1, "gal", "ml").totalBase).toBeCloseTo(3785.411784, 6);
    expect(ingredientCost(invoice(1, 839), 0, 5, "dozen", "unit").centsPerBase).toBeCloseTo(839 / 60, 10);
    expect(ingredientCost(invoice(2, 2000), 0, 6, "l", "ml").totalBase).toBe(12000);
  });
  it("rejects incompatible dimensions, charges, missing quantities, zero and invalid values", () => {
    expect(() => ingredientCost(invoice(), 0, 1, "l", "g")).toThrow("misma medida");
    for (const content of [0, -1, NaN, Infinity]) expect(() => ingredientCost(invoice(), 0, content, "lb", "g")).toThrow();
    expect(() => ingredientCost({ ...invoice(), items: [{ ...invoice().items[0], kind: "charge" }] }, 0, 50, "lb", "g")).toThrow();
    expect(() => ingredientCost(invoice(0), 0, 50, "lb", "g")).toThrow();
    expect(() => ingredientCost({ ...invoice(), currency: "EUR" }, 0, 50, "lb", "g")).toThrow();
  });
  it("excludes partial bill payments, cancelled bills and reversed purchases from sources", () => {
    const data = { entries: [ { id: "paid", kind: "expense", origin: "manual", invoice: invoice() }, { id: "partial", kind: "expense", origin: "bill", invoice: invoice() }, { id: "reversed", kind: "expense", origin: "manual", reversedBy: "reversal", invoice: invoice() } ], bills: [{ id: "bill", direction: "payable", invoice: invoice() }, { id: "cancelled", direction: "payable", cancelledAt: 1, invoice: invoice() }] } as unknown as AccountingData;
    expect(invoiceCostSources(data).map(s => s.sourceId)).toEqual(["bill", "paid"]);
  });
  it("uses invoice date, not linking order, and drops unavailable invoice costs", () => {
    const ingredient = { id: "flour", name: "Flour", baseUnit: "g" as const };
    const links: IngredientLink[] = [ { id: "a", sourceType: "bill", sourceId: "old", lineIndex: 0, ingredientId: "flour", content: 50, contentUnit: "lb", version: 5 }, { id: "b", sourceType: "bill", sourceId: "new", lineIndex: 0, ingredientId: "flour", content: 50, contentUnit: "lb", version: 1 } ];
    const sources = [{ sourceType: "bill" as const, sourceId: "old", invoice: { ...invoice(), date: "2026-01-01" } }, { sourceType: "bill" as const, sourceId: "new", invoice: invoice(1, 2500) }];
    expect(ingredientHistory(ingredient, links, sources)[0].amountCents).toBe(2500);
    expect(ingredientHistory(ingredient, links, sources.slice(0, 1))).toHaveLength(1);
  });
});
