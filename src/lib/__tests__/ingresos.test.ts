import { describe, it, expect } from "vitest";
import { ingresoDe, propinaDe, totalIngresos, totalPropinas } from "../ingresos";

/**
 * El dinero que entró frente al dinero que costó.
 *
 * Todo esto existe para una sola frase: si Ventas suma `totalCents`, un cliente
 * que paga $65 por un pedido de $60 hace que el panel diga $60 y el banco diga
 * $65. Las pruebas de aquí son esa diferencia, caso por caso.
 */

const p = (totalCents: number, tipCents?: number | null) => ({ totalCents, tipCents }) as { totalCents: number; tipCents?: number | null };

describe("propinaDe", () => {
  it("un pedido sin propina no tiene propina", () => {
    expect(propinaDe({ tipCents: undefined })).toBe(0);
    expect(propinaDe({ tipCents: null })).toBe(0);
    expect(propinaDe({ tipCents: 0 })).toBe(0);
  });

  it("lee la que hay", () => {
    expect(propinaDe({ tipCents: 500 })).toBe(500);
  });

  it("una propina negativa o rota cuenta como cero, no como resta", () => {
    // Un número raro guardado en un pedido viejo no puede BAJAR los ingresos:
    // eso sería un error invisible que descuadra un mes entero.
    expect(propinaDe({ tipCents: -500 })).toBe(0);
    expect(propinaDe({ tipCents: NaN })).toBe(0);
    expect(propinaDe({ tipCents: "5" as unknown as number })).toBe(5);
  });
});

describe("ingresoDe", () => {
  it("sin propina, es el total de siempre", () => {
    expect(ingresoDe(p(6000))).toBe(6000);
  });

  it("con propina, es lo que de verdad entró", () => {
    expect(ingresoDe(p(6000, 500))).toBe(6500);
  });

  it("la propina no está DENTRO del total: se suma", () => {
    // Es la decisión que hace que editar un pedido no borre su propina. Si
    // estuviera dentro de totalCents, el primer recálculo la haría desaparecer.
    expect(ingresoDe(p(6000, 500))).not.toBe(6000);
    expect(ingresoDe(p(6000, 500)) - propinaDe(p(6000, 500))).toBe(6000);
  });

  it("un total roto no inventa dinero", () => {
    expect(ingresoDe({ totalCents: NaN as unknown as number, tipCents: 500 })).toBe(500);
  });
});

describe("los totales de un montón de pedidos", () => {
  const pedidos = [p(6000, 500), p(3000), p(4500, 250)];

  it("suma lo que entró, propinas incluidas", () => {
    expect(totalIngresos(pedidos)).toBe(6000 + 500 + 3000 + 4500 + 250);
  });

  it("las propinas se pueden mirar aparte", () => {
    expect(totalPropinas(pedidos)).toBe(750);
  });

  it("ingresos − propinas es lo que costaron los pedidos", () => {
    // La propina cuenta como venta, así que esta resta no se le quita a nadie:
    // es la que pinta la línea "De eso, propinas", para poder decir cuánto del
    // período vino de propinas sin sacarlas de las cuentas.
    expect(totalIngresos(pedidos) - totalPropinas(pedidos)).toBe(13500);
  });

  it("sin pedidos, cero y no NaN", () => {
    expect(totalIngresos([])).toBe(0);
    expect(totalPropinas([])).toBe(0);
  });
});
