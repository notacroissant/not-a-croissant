import { describe, it, expect } from "vitest";
import { porCobrar, zellePorVerificar, facturasAbiertas, restoSinCobrar, diferenciasPorCobrar } from "../porCobrar";
import type { Order } from "../types";

function pedido(p: Partial<Order> & { id: string }): Order {
  return {
    orderNum: "#1", userId: "manual", customerName: "Ana", customerEmail: "", customerPhone: null,
    items: [], totalCents: 10000, dozens: 1, status: 0, fulfillment: "pickup", address: null,
    paymentStatus: "pending", paymentMethod: "cash", createdAt: 1, locale: "es",
    ...p,
  } as Order;
}

describe("porCobrar", () => {
  it("no cuenta los pedidos cancelados", () => {
    // El fallo que motiva todo: un pedido que se cayó sin cobrarse seguía
    // sumando como dinero en camino. Nadie te debe nada por un pedido que no
    // existe.
    const r = porCobrar([
      pedido({ id: "a", totalCents: 20075, cancelledAt: 123 }),
      pedido({ id: "b", totalCents: 5000 }),
    ]);
    expect(r.totalCents).toBe(5000);
  });

  it("un pedido cancelado no aparece en ningún montón", () => {
    const cancelado = [pedido({ id: "a", paymentMethod: "zelle", cancelledAt: 1 })];
    expect(zellePorVerificar(cancelado)).toHaveLength(0);
    expect(restoSinCobrar(cancelado)).toHaveLength(0);
    expect(facturasAbiertas(cancelado)).toHaveLength(0);
  });

  it("separa el Zelle por verificar de lo demás", () => {
    // La otra mitad del fallo: la cifra te mandaba a la pestaña Pagos, que sólo
    // enseña los Zelle. Ibas a buscar el dinero donde no estaba.
    const r = porCobrar([
      pedido({ id: "a", paymentMethod: "zelle", totalCents: 3000 }),
      pedido({ id: "b", paymentMethod: "cash", totalCents: 7000 }),
    ]);
    const zelle = r.montones.find((m) => m.etiqueta.includes("Zelle"));
    expect(zelle?.cents).toBe(3000);
    expect(zelle?.pedidos).toBe(1);
    expect(r.totalCents).toBe(10000);
  });

  it("una factura mandada y sin pagar es su propio montón", () => {
    const r = porCobrar([
      pedido({ id: "a", wholesale: true, stripeInvoiceStatus: "open", totalCents: 40000 }),
    ]);
    expect(r.montones.find((m) => m.etiqueta.includes("Facturas"))?.cents).toBe(40000);
  });

  it("un pedido está en un solo montón, nunca en dos", () => {
    // Un Zelle no puede contarse a la vez como Zelle y como "se cobra al
    // entregar", o el total saldría el doble.
    const orders = [pedido({ id: "a", paymentMethod: "zelle", totalCents: 3000 })];
    expect(zellePorVerificar(orders)).toHaveLength(1);
    expect(restoSinCobrar(orders)).toHaveLength(0);
    expect(porCobrar(orders).totalCents).toBe(3000);
  });

  it("una factura abierta pagada por Zelle cae en facturas, no en Zelle dos veces", () => {
    const orders = [
      pedido({ id: "a", paymentMethod: "zelle", stripeInvoiceStatus: "open", totalCents: 5000 }),
    ];
    expect(porCobrar(orders).totalCents).toBe(5000);
  });

  it("cuenta las diferencias por cobrar, que antes no salían en ningún lado", () => {
    // Un pedido pagado que creció al editarlo: dice "pagado", así que nada te
    // recordaba que te quedaron debiendo la diferencia.
    const r = porCobrar([
      pedido({ id: "a", paymentStatus: "paid", totalCents: 30000, balanceDueCents: 1200 }),
    ]);
    const dif = r.montones.find((m) => m.etiqueta.includes("Diferencias"));
    expect(dif?.cents).toBe(1200);
    // Del pedido pagado sólo se debe la diferencia, no el total.
    expect(r.totalCents).toBe(1200);
  });

  it("una diferencia de un pedido cancelado no se debe", () => {
    expect(diferenciasPorCobrar([
      pedido({ id: "a", paymentStatus: "paid", balanceDueCents: 1200, cancelledAt: 5 }),
    ])).toHaveLength(0);
  });

  it("un pedido pagado sin diferencia no debe nada", () => {
    expect(porCobrar([pedido({ id: "a", paymentStatus: "paid", totalCents: 30000 })]).totalCents).toBe(0);
  });

  it("un reembolsado no debe nada", () => {
    expect(porCobrar([pedido({ id: "a", paymentStatus: "refunded", totalCents: 30000 })]).totalCents).toBe(0);
  });

  it("un cobro fallido tampoco se cuenta como dinero en camino", () => {
    // "Falló" no es "está por llegar": es un cobro que hay que rehacer.
    expect(porCobrar([pedido({ id: "a", paymentStatus: "failed", totalCents: 30000 })]).totalCents).toBe(0);
  });

  it("no enseña montones vacíos", () => {
    const r = porCobrar([pedido({ id: "a", paymentMethod: "zelle", totalCents: 3000 })]);
    expect(r.montones).toHaveLength(1);
    expect(r.montones.every((m) => m.cents > 0)).toBe(true);
  });

  it("sin nada que cobrar, el total es cero y no hay montones", () => {
    expect(porCobrar([])).toEqual({ totalCents: 0, montones: [] });
  });

  it("el total es exactamente la suma de los montones", () => {
    // Es la propiedad que hace que la cifra se pueda explicar.
    const r = porCobrar([
      pedido({ id: "a", paymentMethod: "zelle", totalCents: 3000 }),
      pedido({ id: "b", paymentMethod: "cash", totalCents: 7000 }),
      pedido({ id: "c", stripeInvoiceStatus: "open", totalCents: 40000 }),
      pedido({ id: "d", paymentStatus: "paid", balanceDueCents: 1200 }),
      pedido({ id: "e", totalCents: 9999, cancelledAt: 1 }),
    ]);
    expect(r.totalCents).toBe(r.montones.reduce((a, m) => a + m.cents, 0));
    expect(r.totalCents).toBe(3000 + 7000 + 40000 + 1200);
  });

  it("aguanta un total roto sin dar NaN", () => {
    const r = porCobrar([pedido({ id: "a", totalCents: undefined as unknown as number })]);
    expect(Number.isFinite(r.totalCents)).toBe(true);
    expect(r.totalCents).toBe(0);
  });
});
