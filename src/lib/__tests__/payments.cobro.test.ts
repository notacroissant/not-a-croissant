import { describe, it, expect } from "vitest";
import { cobroCubreElPedido, faltaPorCobrar } from "../payments";

/**
 * Que nadie se lleve el pan pagando menos.
 *
 * El agujero que cierra esto: el webhook marcaba pagado por el id del pedido sin
 * mirar el importe, así que un cobro viejo de $30 daba por pagado un pedido de
 * $630 después de que el cliente pidiera veinte docenas más por teléfono.
 */

describe("cobroCubreElPedido", () => {
  it("el importe exacto vale", () => {
    expect(cobroCubreElPedido(6000, 6000)).toBe(true);
  });

  it("un centavo de menos NO vale", () => {
    // Sin margen a propósito: el PaymentIntent se crea por el total exacto, así
    // que cobrar de menos sólo pasa si el pedido cambió después.
    expect(cobroCubreElPedido(5999, 6000)).toBe(false);
  });

  it("el caso del agujero: pedido que creció después de crear el cobro", () => {
    expect(cobroCubreElPedido(3000, 63000)).toBe(false);
    expect(faltaPorCobrar(3000, 63000)).toBe(60000);
  });

  it("cobrar de MÁS sí vale: el pedido pudo editarse a la baja", () => {
    expect(cobroCubreElPedido(6500, 6000)).toBe(true);
    expect(faltaPorCobrar(6500, 6000)).toBe(0);
  });

  it("un pedido de total 0 no necesita cobro", () => {
    expect(cobroCubreElPedido(0, 0)).toBe(true);
  });

  it("un importe que no es un número no cuenta como pagado", () => {
    // Ante la duda, NO dar por cobrado: equivocarse aquí regala pan.
    expect(cobroCubreElPedido(undefined, 6000)).toBe(false);
    expect(cobroCubreElPedido(null, 6000)).toBe(false);
    expect(cobroCubreElPedido("mucho", 6000)).toBe(false);
    expect(cobroCubreElPedido(6000, undefined)).toBe(false);
  });

  it("lo que falta nunca es negativo", () => {
    expect(faltaPorCobrar(9000, 6000)).toBe(0);
    expect(faltaPorCobrar(-100, 6000)).toBe(6000);
  });
});
