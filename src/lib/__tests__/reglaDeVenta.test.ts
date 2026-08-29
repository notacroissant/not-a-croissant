import { describe, it, expect } from "vitest";
import { buildCatalog, reglaDeVenta } from "../catalog";

/**
 * La frase que dice qué hace la tienda con un producto.
 *
 * Nace de un fallo que costó ventas: el campo "Mínimo" de la ficha llevaba un
 * "½" gris de marcador de posición. Vacío se leía igual que puesto, así que la
 * dueña leía "mínimo media docena" mientras la tienda le decía al cliente que
 * media docena sola no se podía — y los dos tenían razón, porque el campo
 * estaba vacío y vacío significa otra cosa.
 */

// Por id, y no el primero de la lista: buildCatalog devuelve TAMBIÉN los cinco
// productos del código, ordenados, así que [0] no es el que se acaba de definir.
const prod = (doc: Record<string, unknown>) =>
  buildCatalog({ zz: { id: "zz", nameEs: "Medialunas", active: true, sortOrder: 99, ...doc } }).find((p) => p.id === "zz")!;

describe("un producto por docena", () => {
  it("con precio de ½ y mínimo ½: la media se vende sola", () => {
    const f = reglaDeVenta(prod({ unit: "dozen", priceCents: 3000, halfDozenPriceCents: 1500, minQty: 0.5 }));
    expect(f).toContain("se vende sola");
  });

  it("con precio de ½ y SIN mínimo: se puede elegir, pero hay que completar la docena", () => {
    // Éste es el caso que la dueña creía tener resuelto.
    const f = reglaDeVenta(prod({ unit: "dozen", priceCents: 3000, halfDozenPriceCents: 1500 }));
    expect(f).toContain("sumar una docena");
    // Y dice qué tocar para arreglarlo, que es lo que faltaba.
    expect(f).toContain("Escribe ½");
  });

  it("SIN precio de ½: la tienda ni la ofrece, y explica por qué", () => {
    const f = reglaDeVenta(prod({ unit: "dozen", priceCents: 3000 }));
    expect(f).toContain("docenas enteras");
    expect(f).toContain("precio a la ½");
  });

  it("con mínimo 2: lo dice, y avisa de que la ½ desaparece", () => {
    const f = reglaDeVenta(prod({ unit: "dozen", priceCents: 3000, halfDozenPriceCents: 1500, minQty: 2 }));
    expect(f).toContain("Mínimo 2");
    expect(f).toContain("no ofrece la ½");
  });

  it("con mínimo 1½ lo escribe como se dice", () => {
    expect(reglaDeVenta(prod({ unit: "dozen", priceCents: 3000, halfDozenPriceCents: 1500, minQty: 1.5 }))).toContain("1½");
  });
});

describe("un producto por unidad", () => {
  it("sin mínimo, de a uno", () => {
    expect(reglaDeVenta(prod({ unit: "unit", priceCents: 400 }))).toContain("de a uno");
  });

  it("con mínimo 3, lo dice", () => {
    // La crema pastelera va de a 3 porque la crema la hacen ellas.
    expect(reglaDeVenta(prod({ unit: "unit", priceCents: 400, minQty: 3 }))).toContain("Mínimo 3");
  });
});

describe("la frase siempre dice algo", () => {
  it("ninguna configuración se queda muda", () => {
    for (const doc of [
      { unit: "dozen", priceCents: 3000 },
      { unit: "dozen", priceCents: 3000, halfDozenPriceCents: 1500 },
      { unit: "dozen", priceCents: 3000, halfDozenPriceCents: 1500, minQty: 0.5 },
      { unit: "dozen", priceCents: 3000, minQty: 3 },
      { unit: "unit", priceCents: 400 },
      { unit: "unit", priceCents: 400, minQty: 2 },
    ]) {
      expect(reglaDeVenta(prod(doc)).length, JSON.stringify(doc)).toBeGreaterThan(15);
    }
  });
});
