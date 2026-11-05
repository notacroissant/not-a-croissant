import { describe, expect, it } from "vitest";
import { CATALOG } from "../catalog";
import { isThanksgivingCode, isThanksgivingBasket, thanksgivingPresetAvailable, THANKSGIVING_PRESET, THANKSGIVING_DELIVERY_DATE } from "../thanksgivingCheckout";

describe("Thanksgiving low-touch checkout", () => {
  it("recognizes only the intended code and knows the exact service date", () => {
    expect(isThanksgivingCode(" thanksnot35 ")).toBe(true);
    expect(isThanksgivingCode("THANKSNOT36")).toBe(false);
    expect(THANKSGIVING_DELIVERY_DATE).toBe("2026-11-26");
  });
  it("sets exactly 6 fresh classics and 6 allowed fillings by default", () => {
    expect(THANKSGIVING_PRESET).toEqual({ cf: 0.5, dl: 3, jq: 3 });
    expect(isThanksgivingBasket(Object.entries(THANKSGIVING_PRESET).map(([productId, qty]) => ({ productId, qty })))).toBe(true);
    expect(isThanksgivingBasket([{ productId: "cf", qty: 0.5 }, { productId: "dl", qty: 6 }])).toBe(true);
    expect(isThanksgivingBasket([{ productId: "cf", qty: 1 }, { productId: "dl", qty: 12 }])).toBe(true);
    expect(isThanksgivingBasket([{ productId: "cf", qty: 1.5 }, { productId: "jq", qty: 18 }])).toBe(true);
  });
  it("does not mistake extra items or incomplete combos for an eligible cart", () => {
    for (const lines of [
      [],
      [{ productId: "cf", qty: 0.5 }],
      [{ productId: "cf", qty: 0.5 }, { productId: "jq", qty: 3 }],
      [{ productId: "cf", qty: 1 }, { productId: "jq", qty: 6 }],
      [{ productId: "cf", qty: 0.5 }, { productId: "jq", qty: 6 }, { productId: "cp", qty: 1 }],
    ]) expect(isThanksgivingBasket(lines)).toBe(false);
  });
  it("blocks automatic filling if a required product is inactive or out of stock", () => {
    expect(thanksgivingPresetAvailable(CATALOG)).toBe(true);
    expect(thanksgivingPresetAvailable(CATALOG.filter(p => p.id !== "jq"))).toBe(false);
    expect(thanksgivingPresetAvailable(CATALOG.map(p => p.id === "cf" ? { ...p, stock: 0 } : p))).toBe(false);
    expect(thanksgivingPresetAvailable(CATALOG.map(p => p.id === "dl" ? { ...p, stock: 2 } : p))).toBe(false);
    expect(thanksgivingPresetAvailable(CATALOG.map(p => p.id === "jq" ? { ...p, active: false } : p))).toBe(false);
  });
});
