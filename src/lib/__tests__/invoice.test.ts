import { describe, expect, it } from "vitest";

import {
  DEFAULT_INVOICE_DAYS,
  invoiceBlocker,
  invoiceDaysFrom,
  invoiceFooter,
  invoiceLines,
  invoiceMemo,
  invoiceTotalCents,
  MIN_INVOICE_CENTS,
} from "../invoice";
import type { Order } from "../types";

function pedido(over: Partial<Order> = {}): Order {
  return {
    id: "o1", orderNum: "#0042", userId: "manual", customerName: "Café Buenos Aires",
    customerEmail: "cafe@example.com",
    items: [
      { productId: "cf", name: "Clásicas fresh", emoji: "🥐", unit: "dozen", qty: 10, unitPriceCents: 2200, lineTotalCents: 22000 },
    ],
    status: 0, fulfillment: "pickup", pickupDate: null, confirmedDate: null, dateConfirmedAt: null,
    address: null, customerPhone: null, deliveryFeeCents: 0, totalCents: 22000, dozens: 10,
    paymentMethod: "card", paymentStatus: "pending", stripePaymentIntentId: null, wholesale: true,
    zelleProofUrl: null, zelleMarkedSentAt: null, adminNote: null, cancelledAt: null,
    notes: null, createdAt: 0, ...over,
  } as Order;
}

describe("las líneas de la factura", () => {
  it("una línea por producto, con su cantidad delante", () => {
    expect(invoiceLines(pedido())).toEqual([
      { description: "10 × Clásicas fresh", amountCents: 22000 },
    ]);
  });

  it("las medias docenas se leen como medias docenas", () => {
    const o = pedido({
      items: [{ productId: "cf", name: "Clásicas fresh", emoji: "🥐", unit: "dozen", qty: 1.5, unitPriceCents: 2200, lineTotalCents: 3300 }],
      totalCents: 3300,
    });
    expect(invoiceLines(o)[0].description).toBe("1½ × Clásicas fresh");
  });

  // En la factura de un negocio, "Descuento — se retrasó la horneada −$20" es
  // una línea que se puede señalar en una conversación. Un precio ya rebajado
  // sin decirlo obliga al cliente a hacer la resta.
  it("el descuento va como línea negativa, con su motivo", () => {
    const o = pedido({ discountCents: 2000, discountReason: "se retrasó la horneada", totalCents: 20000 });
    const lines = invoiceLines(o);
    expect(lines[1]).toEqual({ description: "Descuento — se retrasó la horneada", amountCents: -2000 });
    expect(invoiceTotalCents(lines)).toBe(o.totalCents);
  });

  it("un descuento sin motivo sigue diciendo que es un descuento", () => {
    const o = pedido({ discountCents: 500, totalCents: 21500 });
    expect(invoiceLines(o)[1].description).toBe("Descuento");
  });

  it("el envío y el recargo por tarjeta son líneas propias", () => {
    const o = pedido({ deliveryFeeCents: 1000, cardFeeCents: 174, totalCents: 23174 });
    const lines = invoiceLines(o);
    expect(lines.map((l) => l.description)).toEqual([
      "10 × Clásicas fresh",
      "Envío a domicilio",
      "Recargo por tarjeta",
    ]);
    expect(invoiceTotalCents(lines)).toBe(23174);
  });

  // Lo único que de verdad importa de este archivo: si esto no cuadra, al
  // cliente le llega una factura por un importe que él no acordó.
  it("las líneas SIEMPRE suman el total del pedido", () => {
    const casos = [
      pedido(),
      pedido({ deliveryFeeCents: 1000, totalCents: 23000 }),
      pedido({ discountCents: 2000, discountReason: "cortesía", totalCents: 20000 }),
      pedido({ deliveryFeeCents: 1000, cardFeeCents: 174, discountCents: 500, totalCents: 22674 }),
    ];
    for (const o of casos) expect(invoiceTotalCents(invoiceLines(o))).toBe(o.totalCents);
  });
});

describe("cuándo NO se puede facturar", () => {
  it("un pedido mayorista se puede", () => {
    expect(invoiceBlocker(pedido())).toBeNull();
  });

  // Un cliente de mostrador paga en el momento; mandarle una factura a quince
  // días no tiene sentido. La regla vive en la misma función que usa el botón,
  // así que la pantalla y el servidor no pueden discrepar.
  it("uno que NO es mayorista, no", () => {
    expect(invoiceBlocker(pedido({ wholesale: false }))).toMatch(/mayorista/i);
    expect(invoiceBlocker(pedido({ wholesale: undefined }))).toMatch(/mayorista/i);
  });

  it("sin email no hay a dónde mandarla, y lo dice", () => {
    expect(invoiceBlocker(pedido({ customerEmail: "  " }))).toMatch(/email/i);
  });

  it("no se le pide dinero a quien ya pagó, ni a un pedido cancelado", () => {
    expect(invoiceBlocker(pedido({ paymentStatus: "paid" }))).toMatch(/ya está pagado/);
    expect(invoiceBlocker(pedido({ cancelledAt: 1 }))).toMatch(/cancelado/);
    expect(invoiceBlocker(pedido({ paymentStatus: "refunded" }))).toMatch(/reembolsado/);
  });

  it("no se manda una segunda factura encima de una sin pagar", () => {
    expect(invoiceBlocker(pedido({ stripeInvoiceStatus: "open" }))).toMatch(/ya hay una factura/i);
    // Pero una pagada o anulada no bloquea volver a facturar.
    expect(invoiceBlocker(pedido({ stripeInvoiceStatus: "void" }))).toBeNull();
  });

  it("por debajo de lo que Stripe cobra, no se manda", () => {
    expect(invoiceBlocker(pedido({ totalCents: MIN_INVOICE_CENTS - 1 }))).toMatch(/50¢/);
    expect(invoiceBlocker(pedido({ totalCents: MIN_INVOICE_CENTS }))).toBeNull();
  });

  it("un pedido sin productos no es una factura", () => {
    expect(invoiceBlocker(pedido({ items: [] }))).toMatch(/productos/);
  });
});

describe("el plazo de pago", () => {
  // El plazo de la casa es una decisión del negocio, no un número cualquiera:
  // si alguien lo cambia sin querer, esta línea lo dice en voz alta.
  it("el de la casa son 15 días", () => {
    expect(DEFAULT_INVOICE_DAYS).toBe(15);
  });

  it("sin poner nada, el de la casa", () => {
    expect(invoiceDaysFrom(undefined)).toBe(DEFAULT_INVOICE_DAYS);
    expect(invoiceDaysFrom("no es un número")).toBe(DEFAULT_INVOICE_DAYS);
    expect(invoiceDaysFrom(-3)).toBe(DEFAULT_INVOICE_DAYS);
  });

  it("cero es válido: vence el mismo día", () => {
    expect(invoiceDaysFrom(0)).toBe(0);
    expect(invoiceDaysFrom("0")).toBe(0);
  });

  it("se acota por arriba, para que un dedo torpe no dé un año de plazo", () => {
    expect(invoiceDaysFrom(30)).toBe(30);
    expect(invoiceDaysFrom(365)).toBe(90);
  });
});

describe("lo que el cliente lee arriba de la factura", () => {
  it("lleva el número de pedido y la fecha acordada", () => {
    expect(invoiceMemo(pedido({ confirmedDate: "2026-09-01" }))).toBe("Pedido #0042 · Retiro 2026-09-01");
    expect(invoiceMemo(pedido({ fulfillment: "delivery", confirmedDate: "2026-09-01" }))).toBe(
      "Pedido #0042 · Entrega 2026-09-01"
    );
  });

  it("sin fecha todavía, sólo el pedido", () => {
    expect(invoiceMemo(pedido())).toBe("Pedido #0042");
  });
});

describe("invoiceFooter", () => {
  it("pone la fecha de entrega, escrita para leerla", () => {
    const pie = invoiceFooter(pedido({ fulfillment: "delivery", confirmedDate: "2026-08-22", address: null }));
    expect(pie).toContain("Entrega a domicilio");
    expect(pie).toContain("22");
    expect(pie).toContain("agosto");
    expect(pie).toContain("2026");
    // Nunca la fecha cruda: el cliente no lee "2026-08-22".
    expect(pie).not.toContain("2026-08-22");
  });

  it("no se corre un día por la zona horaria", () => {
    // Una fecha ISO se interpreta a medianoche UTC, y en Nueva York eso es el
    // día anterior. La factura tiene que decir sábado 22, no viernes 21.
    const pie = invoiceFooter(pedido({ fulfillment: "delivery", confirmedDate: "2026-08-22", address: null }));
    expect(pie).toContain("sábado");
    expect(pie).toContain("22 de agosto");
    expect(pie).not.toContain("21 de agosto");
  });

  it("la fecha confirmada le gana a la que pidió el cliente", () => {
    const pie = invoiceFooter(
      pedido({ fulfillment: "delivery", pickupDate: "2026-08-20", confirmedDate: "2026-08-22", address: null })
    );
    expect(pie).toContain("22 de agosto");
    expect(pie).not.toContain("20 de agosto");
  });

  it("usa la fecha pedida mientras no haya confirmada", () => {
    const pie = invoiceFooter(
      pedido({ fulfillment: "delivery", pickupDate: "2026-08-20", confirmedDate: null, address: null })
    );
    expect(pie).toContain("20 de agosto");
  });

  it("agrega la dirección: con varios locales, la fecha sola no dice a cuál", () => {
    const pie = invoiceFooter(
      pedido({
        fulfillment: "delivery",
        confirmedDate: "2026-08-22",
        address: { line1: "120 Bedford Ave", line2: null, city: "Brooklyn", zip: "11211", instructions: null, lat: null, lng: null },
      })
    );
    expect(pie).toContain("120 Bedford Ave");
    expect(pie).toContain("Brooklyn");
  });

  it("un retiro dice retiro, no entrega", () => {
    const pie = invoiceFooter(pedido({ fulfillment: "pickup", confirmedDate: "2026-08-22" }));
    expect(pie).toContain("Retiro en el obrador");
    expect(pie).not.toContain("Entrega");
  });

  it("sin fecha lo dice, en vez de callarse", () => {
    // Un pie vacío se lee como "no hay entrega".
    const pie = invoiceFooter(pedido({ fulfillment: "delivery", pickupDate: null, confirmedDate: null }));
    expect(pie).toContain("a coordinar");
    expect(pie.length).toBeGreaterThan(0);
  });

  it("aguanta una fecha rota sin romperse", () => {
    const pie = invoiceFooter(pedido({ fulfillment: "delivery", confirmedDate: "no-es-fecha", address: null }));
    expect(pie).toContain("no-es-fecha");
  });
});


describe("facturas pendientes de sincronización", () => {
  it("no crea otra factura si Stripe ya la dio por pagada", () => {
    expect(invoiceBlocker(pedido({ stripeInvoiceStatus: "paid", paymentStatus: "pending" }))).toMatch(/pagada en Stripe/);
  });
  it("no duplica una factura cuya finalización quedó pendiente", () => {
    expect(invoiceBlocker(pedido({ stripeInvoiceStatus: "draft", stripeInvoiceId: "in_draft" }))).toMatch(/preparación/);
  });
});
