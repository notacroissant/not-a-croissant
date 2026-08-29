import { describe, it, expect } from "vitest";
import { ordersToCsv, expensesToCsv } from "../exportCsv";
import type { Expense, Order } from "../types";

/**
 * Los CSV de la contabilidad.
 *
 * Este archivo no lo lee una persona: lo abre una hoja de cálculo y de ahí
 * salen las cuentas del negocio. Un número mal formateado no se ve —el archivo
 * abre igual— y acaba en la declaración de alguien.
 */

function pedido(over: Partial<Order> = {}): Order {
  return {
    id: "o1", orderNum: "#0042", userId: "manual", customerName: "Ana", customerEmail: "ana@x.com",
    items: [{ productId: "cf", name: "Clásicas fresh", emoji: "🥐", unit: "dozen", qty: 2, unitPriceCents: 3000, lineTotalCents: 6000 }],
    status: 4, fulfillment: "pickup", pickupDate: null, confirmedDate: null, address: null, customerPhone: null,
    totalCents: 6000, dozens: 2, paymentMethod: "zelle", paymentStatus: "paid", cancelledAt: null, createdAt: 0,
    ...over,
  } as Order;
}

const filas = (csv: string) => csv.split("\n").map((l) => l.split(","));

describe("los pedidos en CSV", () => {
  it("el dinero va en tres columnas: total, propina y cobrado", () => {
    // Tres cosas distintas. Con una sola columna habría que elegir cuál mentir.
    const [cab, fila] = filas(ordersToCsv([pedido({ tipCents: 500 })]));
    expect(cab).toContain("Total USD");
    expect(cab).toContain("Propina USD");
    expect(cab).toContain("Cobrado USD");
    expect(fila[cab.indexOf("Total USD")]).toBe("60.00");
    expect(fila[cab.indexOf("Propina USD")]).toBe("5.00");
    expect(fila[cab.indexOf("Cobrado USD")]).toBe("65.00");
  });

  it("sin propina, cobrado es el total", () => {
    const [cab, fila] = filas(ordersToCsv([pedido()]));
    expect(fila[cab.indexOf("Propina USD")]).toBe("0.00");
    expect(fila[cab.indexOf("Cobrado USD")]).toBe("60.00");
  });

  it("siempre dos decimales, que es como se suman los dólares", () => {
    const [cab, fila] = filas(ordersToCsv([pedido({ totalCents: 6050 })]));
    expect(fila[cab.indexOf("Total USD")]).toBe("60.50");
  });

  it("una coma en un nombre no parte la fila en dos", () => {
    // El fallo clásico de un CSV hecho a mano: "Pérez, Ana" corre una columna
    // el resto de la fila y el total acaba en la casilla del método de pago.
    const csv = ordersToCsv([pedido({ customerName: 'Pérez, Ana "la del café"' })]);
    const fila = csv.split("\n")[1];
    expect(fila).toContain('"Pérez, Ana ""la del café"""');
    expect(csv.split("\n")).toHaveLength(2);
  });

  it("sin pedidos, queda el encabezado y nada más", () => {
    expect(ordersToCsv([]).split("\n")).toHaveLength(1);
  });
});

describe("los gastos en CSV", () => {
  it("lleva fecha, categoría, monto, nota y factura", () => {
    const g = { id: "g1", date: "2026-08-01", category: "Harina", amountCents: 12345, note: "bolsa de 25kg", receiptUrl: "https://x/y.jpg", createdAt: 0 } as Expense;
    const [cab, fila] = filas(expensesToCsv([g]));
    expect(cab).toEqual(["Fecha", "Categoría", "Monto USD", "Nota", "Factura"]);
    expect(fila[cab.indexOf("Monto USD")]).toBe("123.45");
  });

  it("un gasto sin nota ni factura no rompe la fila", () => {
    const g = { id: "g2", date: "2026-08-02", category: "Luz", amountCents: 5000, note: null, receiptUrl: null, createdAt: 0 } as unknown as Expense;
    expect(filas(expensesToCsv([g]))[1]).toHaveLength(5);
  });
});

describe("lo que no puede pasar al abrir el CSV", () => {
  it("un nombre que empieza por = se neutraliza", () => {
    // Excel y Sheets EJECUTAN esa celda. El nombre lo escribe el cliente.
    const csv = ordersToCsv([pedido({ customerName: "=IMPORTXML(\"http://x\",\"//a\")" })]);
    expect(csv).toContain("'=IMPORTXML");
    expect(csv).not.toMatch(/,=IMPORT/);
  });

  it("también + - @ y el tabulador, que son los otros cuatro arranques", () => {
    for (const malo of ["+1+1", "-2+3", "@SUM(A1)", "\tcmd"]) {
      const csv = ordersToCsv([pedido({ customerName: malo })]);
      expect(csv.split("\n")[1]).toContain("'" + malo.replace(/"/g, '""'));
    }
  });

  it("un nombre normal se queda como está", () => {
    expect(ordersToCsv([pedido({ customerName: "Ana" })]).split("\n")[1]).toContain("Ana");
    expect(ordersToCsv([pedido({ customerName: "Ana" })])).not.toContain("'Ana");
  });

  it("«Cobrado» es 0 en un pedido que no está pagado", () => {
    // Se exportan TODOS los pedidos: pendientes, cancelados y reembolsados.
    const [cab, fila] = filas(ordersToCsv([pedido({ paymentStatus: "pending", tipCents: 500 })]));
    expect(fila[cab.indexOf("Cobrado USD")]).toBe("0.00");
    // El total del pedido sigue estando, que es lo que se pidió.
    expect(fila[cab.indexOf("Total USD")]).toBe("60.00");
  });

  it("un pedido reembolsado tampoco cuenta como cobrado", () => {
    const [cab, fila] = filas(ordersToCsv([pedido({ paymentStatus: "refunded" })]));
    expect(fila[cab.indexOf("Cobrado USD")]).toBe("0.00");
  });
});
