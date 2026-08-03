import { describe, it, expect } from "vitest";
import {
  CATALOG,
  CATALOG_BY_ID,
  customerSteps,
  nextStatus,
  progressPercent,
  statusActionLabel,
  statusNote,
  lineTotalCents,
  halfDozenRuleOk,
  qtyPresetsFor,
  completionOptions,
  cartDozens,
  MIN_LEAD_HOURS,
} from "../catalog";

describe("catalog data", () => {
  it("has the four canonical products with positive prices", () => {
    expect(CATALOG).toHaveLength(4);
    for (const p of CATALOG) {
      expect(p.priceCents).toBeGreaterThan(0);
      expect(["dozen", "unit"]).toContain(p.unit);
    }
    expect(Object.keys(CATALOG_BY_ID).sort()).toEqual(["cf", "cz", "dl", "jq"]);
  });

  it("requires 24h lead time", () => {
    expect(MIN_LEAD_HOURS).toBe(24);
  });
});

describe("nextStatus", () => {
  it("advances delivery orders through all five states", () => {
    expect(nextStatus(0, "delivery")).toBe(1);
    expect(nextStatus(1, "delivery")).toBe(2);
    expect(nextStatus(2, "delivery")).toBe(3);
    expect(nextStatus(3, "delivery")).toBe(4);
    expect(nextStatus(4, "delivery")).toBeNull();
  });

  it("skips 'out for delivery' (3) for pickup orders", () => {
    expect(nextStatus(2, "pickup")).toBe(4); // ready → picked up
    expect(nextStatus(4, "pickup")).toBeNull();
  });
});

describe("customerSteps", () => {
  it("gives 5 steps for delivery and 4 for pickup", () => {
    expect(customerSteps("delivery")).toHaveLength(5);
    expect(customerSteps("pickup")).toHaveLength(4);
  });
});

describe("progressPercent", () => {
  it("is 100% once delivered", () => {
    expect(progressPercent(4, "delivery")).toBe(100);
    expect(progressPercent(4, "pickup")).toBe(100);
  });

  it("never falls below the 6% floor at the first step", () => {
    expect(progressPercent(0, "delivery")).toBeGreaterThanOrEqual(6);
  });
});

describe("labels", () => {
  it("uses the right action label per status/fulfillment", () => {
    expect(statusActionLabel(2, "delivery")).toContain("reparto");
    expect(statusActionLabel(2, "pickup")).toContain("retirado");
    expect(statusActionLabel(4, "pickup")).toBe("");
  });

  it("varies the 'ready' note by fulfillment", () => {
    expect(statusNote(2, "delivery")).not.toBe(statusNote(2, "pickup"));
  });

  it("only claims 'Pago confirmado' at status 0 when actually paid", () => {
    const paid = statusNote(0, "delivery", true);
    const unpaid = statusNote(0, "delivery", false);
    expect(paid).toContain("Pago confirmado");
    expect(unpaid).not.toContain("Pago confirmado");
    expect(paid).not.toBe(unpaid);
    // Default (no flag) must not claim payment either.
    expect(statusNote(0, "pickup")).not.toContain("Pago confirmado");
  });
});

describe("lineTotalCents", () => {
  const rellena = CATALOG_BY_ID["dl"]; // $4/u · $42 dozen
  it("charges unit price below a dozen", () => {
    expect(lineTotalCents(rellena, 5)).toBe(5 * 400);
  });
  it("applies the dozen price for full dozens + remainder at unit price", () => {
    expect(lineTotalCents(rellena, 12)).toBe(4200);
    expect(lineTotalCents(rellena, 14)).toBe(4200 + 2 * 400);
    expect(lineTotalCents(rellena, 24)).toBe(2 * 4200);
  });
  it("ignores dozen pricing on dozen-unit products", () => {
    const clasica = CATALOG_BY_ID["cf"];
    expect(lineTotalCents(clasica, 2)).toBe(2 * clasica.priceCents);
  });
});


describe("lineTotalCents · media docena", () => {
  const cf = CATALOG_BY_ID["cf"]; // $25 la docena, $14 la media
  it("cobra el precio propio de la media (no la mitad)", () => {
    expect(lineTotalCents(cf, 0.5)).toBe(1400);
  });
  it("suma docenas enteras + la media", () => {
    expect(lineTotalCents(cf, 1)).toBe(2500);
    expect(lineTotalCents(cf, 1.5)).toBe(2500 + 1400);
    expect(lineTotalCents(cf, 2.5)).toBe(2 * 2500 + 1400);
  });
  it("sin precio de media configurado, cae a la mitad de la docena", () => {
    const sinMedia = { ...cf, halfDozenPriceCents: null };
    expect(lineTotalCents(sinMedia, 0.5)).toBe(1250);
  });
  it("cantidad 0 o negativa no cobra nada", () => {
    expect(lineTotalCents(cf, 0)).toBe(0);
    expect(lineTotalCents(cf, -1)).toBe(0);
  });
});

describe("halfDozenRuleOk", () => {
  const dozen = { dozenFactor: 1 };      // clásicas
  const unit = { dozenFactor: 1 / 12 };  // rellenas
  it("deja pasar pedidos sin medias", () => {
    expect(halfDozenRuleOk([{ qty: 1, ...dozen }])).toBe(true);
    expect(halfDozenRuleOk([{ qty: 3, ...unit }])).toBe(true); // 3 rellenas sueltas siguen valiendo
  });
  it("media + media completa la docena", () => {
    expect(halfDozenRuleOk([{ qty: 0.5, ...dozen }, { qty: 6, ...unit }])).toBe(true);
  });
  it("rechaza la media sola", () => {
    expect(halfDozenRuleOk([{ qty: 0.5, ...dozen }])).toBe(false);
  });
  it("rechaza media + 3 rellenas (no llega a 12)", () => {
    expect(halfDozenRuleOk([{ qty: 0.5, ...dozen }, { qty: 3, ...unit }])).toBe(false);
  });
  it("media de clásicas + media de clásicas también suma docena", () => {
    expect(halfDozenRuleOk([{ qty: 0.5, ...dozen }, { qty: 0.5, ...dozen }])).toBe(true);
  });
});

describe("qtyPresetsFor", () => {
  it("ofrece la media solo cuando el dueño le puso precio", () => {
    expect(qtyPresetsFor(CATALOG_BY_ID["cf"])).toEqual([0.5, 1, 2, 3]);
    expect(qtyPresetsFor({ ...CATALOG_BY_ID["cf"], halfDozenPriceCents: null })).toEqual([1, 2, 3]);
  });
  it("los productos por unidad con precio de docena arrancan en 6 y siguen en docenas", () => {
    expect(qtyPresetsFor(CATALOG_BY_ID["dl"])).toEqual([6, 12, 24, 36]);
  });
  it("un producto por unidad sin precio de docena se pide de a poco", () => {
    expect(qtyPresetsFor({ ...CATALOG_BY_ID["dl"], dozenPriceCents: null })).toEqual([1, 2, 3, 6]);
  });
});

describe("cartDozens", () => {
  it("mezcla docenas y unidades en la misma cuenta", () => {
    expect(cartDozens([{ qty: 0.5, dozenFactor: 1 }, { qty: 6, dozenFactor: 1 / 12 }])).toBeCloseTo(1);
  });
  it("ignora las líneas vacías", () => {
    expect(cartDozens([{ qty: 0, dozenFactor: 1 }])).toBe(0);
  });
});

describe("completionOptions", () => {
  const products = CATALOG;
  it("no sugiere nada cuando el pedido ya está bien", () => {
    expect(completionOptions(products, { cf: 1 })).toEqual([]);
    expect(completionOptions(products, { cf: 0.5, dl: 6 })).toEqual([]);
  });
  it("con media sola, ofrece completar y cada opción deja el pedido válido", () => {
    const opts = completionOptions(products, { cf: 0.5 });
    expect(opts.length).toBeGreaterThan(0);
    for (const o of opts) {
      const next = { cf: 0.5, [o.productId]: (o.productId === "cf" ? 0.5 : 0) + o.addQty };
      const lines = products.map((p) => ({ qty: next[p.id] || 0, dozenFactor: p.dozenFactor }));
      expect(halfDozenRuleOk(lines)).toBe(true);
    }
  });
  it("pide exactamente lo que falta: media + 3 rellenas necesita 3 rellenas más", () => {
    const opts = completionOptions(products, { cf: 0.5, dl: 3 });
    const dl = opts.find((o) => o.productId === "dl");
    expect(dl?.addQty).toBe(3);
    expect(dl?.addCents).toBe(3 * 400);
  });
  it("ordena de más barato a más caro", () => {
    const opts = completionOptions(products, { cf: 0.5 });
    expect(opts.map((o) => o.addCents)).toEqual([...opts.map((o) => o.addCents)].sort((a, b) => a - b));
  });
  it("no sugiere más de lo que hay en stock", () => {
    const sinStock = products.map((p) => (p.id === "dl" ? { ...p, stock: 2 } : p));
    expect(completionOptions(sinStock, { cf: 0.5 }).some((o) => o.productId === "dl")).toBe(false);
  });
});
