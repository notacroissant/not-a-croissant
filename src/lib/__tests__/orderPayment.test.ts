import { describe, expect, it } from "vitest";

import { aplicarCambio, bloqueoDeCambio, cobradoPorStripe, ESTADOS_A_MANO, MAX_PROPINA_CENTS, METODOS_A_MANO, pagoDeFacturaPorRevisar, propinaBlocker, topeDePropina } from "../orderPayment";
import type { Order } from "../types";

function pedido(over: Partial<Order> = {}): Order {
  return {
    id: "o1", orderNum: "#0042", userId: "manual", customerName: "Ana", customerEmail: "a@b.c",
    items: [], status: 0, fulfillment: "pickup", pickupDate: null, confirmedDate: null,
    dateConfirmedAt: null, address: null, customerPhone: null, deliveryFeeCents: 0,
    totalCents: 6000, dozens: 2, paymentMethod: "zelle", paymentStatus: "pending",
    stripePaymentIntentId: null, zelleProofUrl: null, zelleMarkedSentAt: null,
    adminNote: null, cancelledAt: null, notes: null, createdAt: 0, ...over,
  } as Order;
}

describe("lo que sí se puede corregir", () => {
  it("marcar pagado un pedido que se cobró en el mostrador", () => {
    const o = pedido();
    expect(bloqueoDeCambio(o, { paymentStatus: "paid" })).toBeNull();
    const r = aplicarCambio(o, { paymentStatus: "paid" });
    expect(r.patch.paymentStatus).toBe("paid");
    expect(r.resumen).toContain("de sin pagar a pagado");
  });

  it("cambiar Zelle por efectivo, que es el caso que lo pidió", () => {
    const o = pedido();
    expect(bloqueoDeCambio(o, { paymentMethod: "cash" })).toBeNull();
    const r = aplicarCambio(o, { paymentMethod: "cash", paymentStatus: "paid" });
    expect(r.patch).toMatchObject({ paymentMethod: "cash", paymentStatus: "paid" });
  });

  it("desmarcar un pago que se marcó por error", () => {
    const o = pedido({ paymentStatus: "paid" });
    expect(bloqueoDeCambio(o, { paymentStatus: "pending" })).toBeNull();
    expect(aplicarCambio(o, { paymentStatus: "pending" }).patch.paymentStatus).toBe("pending");
  });

  it("guardar lo mismo que ya estaba no escribe nada", () => {
    const r = aplicarCambio(pedido(), { paymentStatus: "pending", paymentMethod: "zelle" });
    expect(r.patch).toEqual({});
    expect(r.resumen).toBe("Sin cambios en el pago");
  });
});

describe("lo que NO se deja hacer", () => {
  // Marcarlo no devuelve un centavo: el obrador creería que el cliente ya tiene
  // su dinero, y el cliente estaría esperándolo.
  it("poner «reembolsado» a mano, y dice dónde está el botón que sí lo mueve", () => {
    const e = bloqueoDeCambio(pedido(), { paymentStatus: "refunded" as never });
    expect(e).toMatch(/no devuelve el dinero/i);
    expect(e).toMatch(/reembolsar/i);
  });

  it("sacar de «reembolsado» un pedido ya reembolsado", () => {
    expect(bloqueoDeCambio(pedido({ paymentStatus: "refunded" }), { paymentStatus: "paid" })).toMatch(/descuadrado/i);
  });

  // Decir que fue efectivo no lo convierte en efectivo: sólo rompe la cuenta de
  // comisiones y el reembolso, que necesita saber por dónde salió el dinero.
  it("cambiarle el método a un pedido que cobró Stripe", () => {
    const o = pedido({ paymentMethod: "card", paymentStatus: "paid", stripePaymentIntentId: "pi_1" });
    expect(bloqueoDeCambio(o, { paymentMethod: "cash" })).toMatch(/lo cobró Stripe/i);
    // Pero el ESTADO sí se puede tocar (un reembolso fuera de la app, por ejemplo).
    expect(bloqueoDeCambio(o, { paymentStatus: "pending" })).toBeNull();
  });

  it.each(["zelle", "cash", "card", "other"] as const)("una factura cobrada online manda sobre la etiqueta %s", paymentMethod => {
    const o = pedido({ paymentMethod, stripeInvoiceId: "in_1", stripeInvoiceStatus: "paid", stripeInvoicePaymentSource: "stripe" });
    expect(cobradoPorStripe(o)).toBe(true);
    expect(bloqueoDeCambio(o, { paymentMethod: paymentMethod === "cash" ? "zelle" : "cash" })).toMatch(/Stripe/i);
  });

  it("paid no prueba un cobro online y las facturas externas no se devuelven por Stripe", () => {
    const o = pedido({ paymentMethod: "card", paymentStatus: "paid", stripeInvoiceId: "in_1", stripeInvoiceStatus: "paid" });
    expect(cobradoPorStripe(o)).toBe(false);
    expect(pagoDeFacturaPorRevisar(o)).toBe(true);
    expect(bloqueoDeCambio(o, { paymentMethod: "cash" })).toMatch(/Comprueba primero/);
    expect(cobradoPorStripe({ ...o, stripeInvoicePaymentSource: "external" })).toBe(false);
    expect(pagoDeFacturaPorRevisar({ ...o, stripeInvoicePaymentSource: "external" })).toBe(false);
  });

  it("un cargo directo se comprueba aunque conserve una etiqueta manual", () => {
    expect(cobradoPorStripe(pedido({ paymentMethod: "zelle", stripePaymentIntentId: "pi_paid" }))).toBe(true);
  });

  it("un pedido cancelado no se toca", () => {
    expect(bloqueoDeCambio(pedido({ cancelledAt: 1 }), { paymentStatus: "paid" })).toMatch(/cancelado/i);
  });

  it("un estado o un método inventados", () => {
    expect(bloqueoDeCambio(pedido(), { paymentStatus: "regalado" as never })).toMatch(/no existe/i);
    expect(bloqueoDeCambio(pedido(), { paymentMethod: "trueque" as never })).toMatch(/no existe/i);
  });

  it("las listas de lo que se puede fijar son las que son", () => {
    expect(ESTADOS_A_MANO).toEqual(["pending", "paid", "failed"]);
    expect(METODOS_A_MANO).toEqual(["cash", "zelle", "card", "other"]);
    expect(ESTADOS_A_MANO).not.toContain("refunded");
  });
});

describe("los efectos que no son obvios", () => {
  // Si te pagaron en efectivo, Stripe no se quedó nada. Dejar la cifra puesta
  // restaría de la ganancia neta un dinero que nadie cobró.
  it("pasar a efectivo borra la comisión de Stripe anotada", () => {
    const o = pedido({ paymentMethod: "card", paymentStatus: "paid", stripeFeeCents: 204 });
    const r = aplicarCambio(o, { paymentMethod: "cash" });
    expect(r.patch.stripeFeeCents).toBe(null);
    expect(r.resumen).toContain("comisión de Stripe");
  });

  it("pasar a tarjeta NO inventa una comisión", () => {
    const r = aplicarCambio(pedido({ paymentMethod: "cash" }), { paymentMethod: "card" });
    expect("stripeFeeCents" in r.patch).toBe(false);
  });

  it("marcarlo pagado salda la diferencia por cobrar", () => {
    const o = pedido({ balanceDueCents: 1200 });
    expect(aplicarCambio(o, { paymentStatus: "paid" }).patch.balanceDueCents).toBe(0);
    // Y si no debía nada, no toca ese campo.
    expect("balanceDueCents" in aplicarCambio(pedido(), { paymentStatus: "paid" }).patch).toBe(false);
  });

  it("queda la marca de cuándo se corrigió, para poder mirarlo después", () => {
    const r = aplicarCambio(pedido(), { paymentStatus: "paid" });
    expect(typeof r.patch.paymentEditedAt).toBe("number");
  });
});

describe("qué se mira dos veces", () => {
  // Declarar cobrado algo que la aplicación no cobró es dinero que sólo existe
  // porque alguien lo escribió.
  it("marcar pagado va señalado en el registro; lo demás no", () => {
    expect(aplicarCambio(pedido(), { paymentStatus: "paid" }).flagged).toBe(true);
    expect(aplicarCambio(pedido({ paymentStatus: "paid" }), { paymentStatus: "pending" }).flagged).toBe(false);
    expect(aplicarCambio(pedido(), { paymentMethod: "cash" }).flagged).toBe(false);
  });
});

describe("la propina", () => {
  // Nace de un caso de verdad: un cliente mandó por Zelle más de lo que costaba
  // el pedido porque quiso dejar propina. Ese dinero entró, así que tiene que
  // aparecer en algún sitio — y no dentro del total, o la primera edición del
  // pedido lo borraría sin que nadie se enterara.
  it("se anota lo que pagó de más", () => {
    const r = aplicarCambio(pedido({ totalCents: 6000 }), { tipCents: 500 });
    expect(r.patch.tipCents).toBe(500);
    expect(r.resumen).toContain("propina");
  });

  it("no toca el total del pedido", () => {
    // El pedido sigue costando lo que cuesta: reembolsarlo o facturarlo no
    // pueden depender de si alguien dejó propina.
    const r = aplicarCambio(pedido({ totalCents: 6000 }), { tipCents: 500 });
    expect("totalCents" in r.patch).toBe(false);
  });

  it("se puede quitar", () => {
    const r = aplicarCambio(pedido({ tipCents: 500 }), { tipCents: 0 });
    expect(r.patch.tipCents).toBe(null);
    expect(r.resumen).toContain("se quita la propina");
  });

  it("volver a anotar la misma no escribe nada", () => {
    const r = aplicarCambio(pedido({ tipCents: 500, tipSource: "manual" }), { tipCents: 500 });
    expect(Object.keys(r.patch)).toHaveLength(0);
  });

  it("anotar una propina NO marca el pedido como pagado", () => {
    // Es la línea que no se puede cruzar: nada de este archivo declara cobrado
    // un dinero que la aplicación no cobró.
    const r = aplicarCambio(pedido({ paymentStatus: "pending" }), { tipCents: 500 });
    expect("paymentStatus" in r.patch).toBe(false);
    expect(r.flagged).toBe(false);
  });

  it("una propina más grande que el pedido se rechaza", () => {
    // No es una regla del negocio: es una red. Un cero de más aquí ensucia las
    // cuentas de un mes entero.
    expect(propinaBlocker({ totalCents: 6000 }, 500)).toBeNull();
    expect(propinaBlocker({ totalCents: 6000 }, 6000)).toBeNull();
    expect(propinaBlocker({ totalCents: 6000 }, 6001)).toContain("más grande que el pedido");
  });

  it("y nunca pasa del tope, por grande que sea el pedido", () => {
    expect(topeDePropina({ totalCents: 500_000 })).toBe(MAX_PROPINA_CENTS);
    expect(propinaBlocker({ totalCents: 500_000 }, MAX_PROPINA_CENTS + 1)).not.toBeNull();
  });

  it("una propina negativa o que no es un número se rechaza", () => {
    expect(propinaBlocker({ totalCents: 6000 }, -100)).not.toBeNull();
    expect(propinaBlocker({ totalCents: 6000 }, "mucho")).not.toBeNull();
    expect(propinaBlocker({ totalCents: 6000 }, 0)).toBeNull();
  });

  it("un pedido cancelado no admite propina", () => {
    expect(bloqueoDeCambio(pedido({ cancelledAt: 1 }), { tipCents: 500 })).not.toBeNull();
  });
});

