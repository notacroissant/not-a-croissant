import { describe, it, expect } from "vitest";
import { bizConfigDesde, diasCerrados, tiendaAbierta, BIZ_CONFIG_VACIA } from "../bizConfig";
import { DEFAULT_DELIVERY_FEE_CENTS } from "../fees";

/**
 * Los ajustes del negocio, leídos de un documento que escribe una persona
 * desde un formulario. Todo lo de aquí es la misma pregunta: ¿qué pasa cuando
 * un campo no está, o está con la forma equivocada?
 *
 * Importa porque estos valores no son adorno: el costo de envío se cobra, y el
 * tope de docenas cierra días de venta.
 */

describe("bizConfigDesde", () => {
  it("un documento vacío no deja la tienda sin costo de envío", () => {
    expect(bizConfigDesde({}).deliveryFeeCents).toBe(DEFAULT_DELIVERY_FEE_CENTS);
    expect(bizConfigDesde(null)).toEqual(BIZ_CONFIG_VACIA);
  });

  it("un envío de 0 es envío GRATIS, no un campo sin poner", () => {
    // El caso que se rompería con un `|| DEFAULT`: quien pone 0 quiere decir
    // gratis, y volver a la tarifa de la casa le cobraría a un cliente algo
    // que decidió no cobrar.
    expect(bizConfigDesde({ deliveryFeeCents: 0 }).deliveryFeeCents).toBe(0);
  });

  it("lee lo que hay, tal cual", () => {
    const c = bizConfigDesde({
      zelleRecipient: "pagos@x.com", zelleName: "Obrador", pickupPoints: ["Bedford", "Union"],
      maxDozensPerDay: 12, deliveryFeeCents: 900, cardFeePct: 3, closedMessage: "Volvemos el lunes",
    });
    expect(c).toMatchObject({
      zelleRecipient: "pagos@x.com", zelleName: "Obrador", pickupPoints: ["Bedford", "Union"],
      maxDozensPerDay: 12, deliveryFeeCents: 900, cardFeePct: 3, closedMessage: "Volvemos el lunes",
    });
  });

  it("un recargo por tarjeta de 0 o negativo es NO cobrar recargo", () => {
    expect(bizConfigDesde({ cardFeePct: 0 }).cardFeePct).toBe(0);
    expect(bizConfigDesde({ cardFeePct: -2 }).cardFeePct).toBe(0);
  });

  it("los puntos de retiro que no son texto se caen", () => {
    expect(bizConfigDesde({ pickupPoints: ["Bedford", 7, null, "Union"] }).pickupPoints).toEqual(["Bedford", "Union"]);
    expect(bizConfigDesde({ pickupPoints: "Bedford" }).pickupPoints).toEqual([]);
  });

  it("un tope de docenas roto es SIN límite, no un límite raro", () => {
    // Un límite inventado dejaría de tomar pedidos sin que nadie lo pidiera.
    expect(bizConfigDesde({ maxDozensPerDay: "muchas" }).maxDozensPerDay).toBe(0);
    expect(bizConfigDesde({ maxDozensPerDay: null }).maxDozensPerDay).toBe(0);
  });
});

describe("el estado de la tienda", () => {
  it("sin el campo, la tienda está ABIERTA", () => {
    // Una tienda que se cierra sola porque falta un campo es una tienda que
    // deja de vender sin que nadie lo decida.
    expect(tiendaAbierta({})).toBe(true);
    expect(tiendaAbierta(null)).toBe(true);
  });

  it("sólo un false expreso la cierra", () => {
    expect(tiendaAbierta({ preordersOpen: false })).toBe(false);
    expect(tiendaAbierta({ preordersOpen: true })).toBe(true);
  });
});

describe("los días cerrados", () => {
  it("sin días cerrados, ninguno", () => {
    expect(diasCerrados({})).toEqual([]);
  });

  it("se quedan las fechas con forma de fecha", () => {
    expect(diasCerrados({ blockedDates: ["2026-08-27", "mañana", 5, "2026-08-28"] })).toEqual(["2026-08-27", "2026-08-28"]);
  });
});
