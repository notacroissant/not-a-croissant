import { describe, it, expect } from "vitest";
import { priceWarnings } from "../priceWarnings";
import { CATALOG_BY_ID } from "../catalog";
import type { Product } from "../types";

const cf = CATALOG_BY_ID["cf"]; // clásicas: por docena, con precio de ½
const dl = CATALOG_BY_ID["dl"]; // rellenas: por unidad, con precio de docena

const dozen = (o: Partial<Product> = {}): Product => ({ ...cf, ...o });
const unit = (o: Partial<Product> = {}): Product => ({ ...dl, ...o });

describe("priceWarnings", () => {
  it("no molesta cuando los precios reales estan bien", () => {
    expect(priceWarnings(cf)).toEqual([]);
    expect(priceWarnings(dl)).toEqual([]);
  });

  it("avisa si pusiste el precio de una medialuna donde va el de la docena", () => {
    // El error que provoca el campo que decia solo "$".
    const w = priceWarnings(dozen({ priceCents: 475, halfDozenPriceCents: null }));
    expect(w).toHaveLength(1);
    expect(w[0]).toContain("DOCENA entera");
  });

  it("avisa si pusiste el precio de la docena donde va el de una medialuna", () => {
    const w = priceWarnings(unit({ priceCents: 5000, dozenPriceCents: null }));
    expect(w).toHaveLength(1);
    expect(w[0]).toContain("UNA medialuna");
  });

  it("avisa si la media docena no es mas barata que la docena", () => {
    expect(priceWarnings(dozen({ halfDozenPriceCents: 3000 }))[0]).toContain("media docena");
    expect(priceWarnings(dozen({ halfDozenPriceCents: 3500 }))[0]).toContain("media docena");
    // Justo por debajo no molesta.
    expect(priceWarnings(dozen({ halfDozenPriceCents: 2999 }))).toEqual([]);
  });

  it("avisa si la docena sale mas que llevar 12 sueltas", () => {
    // 12 x $4.75 = $57, asi que $60 la docena es peor negocio para el cliente.
    const w = priceWarnings(unit({ dozenPriceCents: 6000 }));
    expect(w).toHaveLength(1);
    expect(w[0]).toContain("12 sueltas");
    // Exactamente igual tampoco es un descuento.
    expect(priceWarnings(unit({ dozenPriceCents: 475 * 12 }))).toHaveLength(1);
    expect(priceWarnings(unit({ dozenPriceCents: 475 * 12 - 1 }))).toEqual([]);
  });

  it("puede juntar mas de un aviso", () => {
    expect(priceWarnings(dozen({ priceCents: 400, halfDozenPriceCents: 400 }))).toHaveLength(2);
  });

  it("un producto sin precio de media o de docena no dispara ese aviso", () => {
    expect(priceWarnings(dozen({ halfDozenPriceCents: null }))).toEqual([]);
    expect(priceWarnings(unit({ dozenPriceCents: null }))).toEqual([]);
  });

  it("no dice nada de un precio invalido: de eso ya se queja el formulario", () => {
    expect(priceWarnings(dozen({ priceCents: 0 }))).toEqual([]);
    expect(priceWarnings(dozen({ priceCents: NaN }))).toEqual([]);
  });
});
