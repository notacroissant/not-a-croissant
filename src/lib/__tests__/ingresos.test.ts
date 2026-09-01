import { describe, it, expect } from "vitest";
import { ingresoDe, propinaDe, totalIngresos, totalPropinas, totalReembolsado } from "../ingresos";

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

/**
 * El reembolso parcial: el error que estaba en los libros.
 *
 * Un pedido devuelto A MEDIAS sigue marcado como pagado —a propósito, porque se
 * cobró— así que Ventas lo seguía contando entero. Cada devolución parcial
 * inflaba las ventas, el resumen semanal, la ganancia neta y el CSV del
 * contable, exactamente por lo devuelto. Y no se ve mirando: el número sale,
 * sólo que de más.
 */
describe("los reembolsos se restan de lo que entró", () => {
  it("una devolución parcial baja el ingreso por su importe", () => {
    expect(ingresoDe({ totalCents: 6000, tipCents: 0, refundedCents: 1000 })).toBe(5000);
  });

  it("la propina sigue sumando, y el reembolso restando, a la vez", () => {
    expect(ingresoDe({ totalCents: 6000, tipCents: 500, refundedCents: 1000 })).toBe(5500);
  });

  it("sin reembolso, nada cambia respecto a antes", () => {
    expect(ingresoDe({ totalCents: 6000, tipCents: 500 })).toBe(6500);
    expect(ingresoDe({ totalCents: 6000, tipCents: 0, refundedCents: 0 })).toBe(6000);
  });

  it("devolver todo deja el ingreso en cero, no en negativo", () => {
    expect(ingresoDe({ totalCents: 6000, tipCents: 0, refundedCents: 6000 })).toBe(0);
  });

  it("un reembolso mayor que el pedido se corta en cero", () => {
    // No debería poder pasar —la ruta no deja devolver más de lo cobrado— pero
    // un ingreso negativo restando de la suma del mes sería un agujero mucho
    // más difícil de encontrar que un cero.
    expect(ingresoDe({ totalCents: 6000, tipCents: 0, refundedCents: 99999 })).toBe(0);
  });

  it("un campo con basura no resta nada", () => {
    for (const v of [null, undefined, -500, NaN]) {
      expect(ingresoDe({ totalCents: 6000, tipCents: 0, refundedCents: v as number }), String(v)).toBe(6000);
    }
  });

  it("un número escrito como texto sí cuenta, igual que en la propina", () => {
    // Firestore guarda números, así que esto no debería pasar. Pero si un día
    // llega un "1000", tratarlo como cero escondería una devolución de diez
    // dólares — y las dos funciones de este archivo tienen que decidirlo igual.
    expect(ingresoDe({ totalCents: 6000, tipCents: 0, refundedCents: "1000" as unknown as number })).toBe(5000);
    expect(propinaDe({ tipCents: "500" as unknown as number })).toBe(500);
  });

  it("la suma de varios pedidos también lo descuenta", () => {
    const pedidos = [
      { totalCents: 6000, tipCents: 0, refundedCents: 1000 },
      { totalCents: 3000, tipCents: 200 },
    ];
    expect(totalIngresos(pedidos)).toBe(5000 + 3200);
  });

  it("totalReembolsado enseña lo devuelto aparte, sin restarlo dos veces", () => {
    const pedidos = [{ refundedCents: 1000 }, { refundedCents: 250 }, {}];
    expect(totalReembolsado(pedidos)).toBe(1250);
  });
});
