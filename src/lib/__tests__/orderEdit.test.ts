import { describe, expect, it } from "vitest";

import { CATALOG_BY_ID, lineTotalCents } from "../catalog";
import {
  chargedCentsOf,
  discountCentsFor,
  lineChanges,
  missingDiscountReason,
  netPaidCents,
  paymentOutcome,
  recalcOrder,
  MAX_REASON_LEN,
  type EditDiscount,
} from "../orderEdit";
import type { Order, OrderItem } from "../types";

const CAT = CATALOG_BY_ID;
const CF = CAT.cf; // clásicas fresh: $30 la docena, ½ a $15
const DL = CAT.dl; // rellenas dulce de leche: $4.75 la unidad, $50 la docena
const CP = CAT.cp; // crema pastelera: igual que dl, pero con mínimo de 3

function linea(id: string, qty: number): OrderItem {
  const p = CAT[id];
  return {
    productId: p.id,
    name: p.nameEs,
    emoji: p.emoji,
    unit: p.unit,
    qty,
    unitPriceCents: p.priceCents,
    lineTotalCents: lineTotalCents(p, qty),
  };
}

/** Un pedido con lo justo para lo que se prueba aquí. */
function pedido(over: Partial<Order> = {}): Order {
  const items = over.items ?? [linea("cf", 2)];
  const itemsCents = items.reduce((a, i) => a + i.lineTotalCents, 0);
  return {
    id: "o1",
    orderNum: "#0001",
    userId: "u1",
    customerName: "Ana",
    customerEmail: "ana@example.com",
    items,
    status: 0,
    fulfillment: "pickup",
    pickupDate: null,
    confirmedDate: null,
    dateConfirmedAt: null,
    address: null,
    customerPhone: null,
    deliveryFeeCents: 0,
    totalCents: itemsCents,
    dozens: 2,
    paymentMethod: "card",
    paymentStatus: "paid",
    stripePaymentIntentId: "pi_1",
    zelleProofUrl: null,
    zelleMarkedSentAt: null,
    adminNote: null,
    refundedCents: 0,
    cancelledAt: null,
    notes: null,
    createdAt: 0,
    ...over,
  };
}

const SIN: EditDiscount = { mode: "fixed", value: 0, reason: "" };

describe("recalcular el pedido", () => {
  it("los precios salen del catálogo, no de lo que llegue", () => {
    const r = recalcOrder(pedido(), CAT, [{ productId: "cf", qty: 3 }], SIN);
    expect(r.itemsCents).toBe(9000);
    expect(r.totalCents).toBe(9000);
    expect(r.items[0].lineTotalCents).toBe(9000);
    expect(r.dozens).toBe(3);
  });

  it("respeta el precio de la media docena y el de la docena suelta", () => {
    // 1½ docenas de clásicas = $30 + $15.
    expect(recalcOrder(pedido(), CAT, [{ productId: "cf", qty: 1.5 }], SIN).itemsCents).toBe(4500);
    // 14 rellenas = una docena a $50 + 2 sueltas a $4.75.
    expect(recalcOrder(pedido(), CAT, [{ productId: "dl", qty: 14 }], SIN).itemsCents).toBe(5000 + 950);
  });

  it("el obrador carga por debajo del mínimo del cliente", () => {
    // La crema pastelera va de a 3 en la tienda. Aquí no: si el cliente pidió
    // una, una es. Con snapQty esto habría quedado guardado como 3 en silencio.
    const r = recalcOrder(pedido(), CAT, [{ productId: "cp", qty: 1 }], SIN);
    expect(r.items[0].qty).toBe(1);
    expect(r.itemsCents).toBe(CP.priceCents);
  });

  it("descarta un producto que no existe en vez de romperse", () => {
    const r = recalcOrder(pedido(), CAT, [{ productId: "no-existe", qty: 2 }, { productId: "cf", qty: 1 }], SIN);
    expect(r.items.map((i) => i.productId)).toEqual(["cf"]);
  });

  it("vaciar el pedido deja el total en el envío, no en negativo", () => {
    const r = recalcOrder(pedido({ deliveryFeeCents: 1000, fulfillment: "delivery" }), CAT, [], SIN);
    expect(r.items).toEqual([]);
    expect(r.itemsCents).toBe(0);
    expect(r.totalCents).toBe(1000);
  });

  it("el envío no se recalcula: el viaje ya se acordó", () => {
    const r = recalcOrder(pedido({ deliveryFeeCents: 1000 }), CAT, [{ productId: "cf", qty: 1 }], SIN);
    expect(r.deliveryFeeCents).toBe(1000);
    expect(r.totalCents).toBe(3000 + 1000);
  });
});

describe("el descuento", () => {
  it("en porcentaje y en dólares dan lo mismo cuando deben", () => {
    const items = [{ productId: "cf", qty: 2 }]; // $60
    const pct = recalcOrder(pedido(), CAT, items, { mode: "percent", value: 10, reason: "x" });
    const fijo = recalcOrder(pedido(), CAT, items, { mode: "fixed", value: 600, reason: "x" });
    expect(pct.discountCents).toBe(600);
    expect(fijo.discountCents).toBe(600);
    expect(pct.totalCents).toBe(fijo.totalCents);
    expect(pct.totalCents).toBe(5400);
  });

  it("nunca descuenta más de lo que valen los productos", () => {
    // Ni un descuento gigante puede dejar al obrador pagándole al cliente.
    expect(discountCentsFor({ mode: "fixed", value: 99999, reason: "" }, 6000)).toBe(6000);
    expect(discountCentsFor({ mode: "percent", value: 500, reason: "" }, 6000)).toBe(6000);
  });

  it("no toca el envío: se descuenta la mercadería, no el viaje", () => {
    const r = recalcOrder(pedido({ deliveryFeeCents: 1000 }), CAT, [{ productId: "cf", qty: 2 }], {
      mode: "percent",
      value: 100,
      reason: "cortesía",
    });
    expect(r.discountCents).toBe(6000);
    expect(r.totalCents).toBe(1000);
  });

  it("un descuento de cero o negativo es no haber puesto ninguno", () => {
    expect(discountCentsFor({ mode: "fixed", value: 0, reason: "" }, 6000)).toBe(0);
    expect(discountCentsFor({ mode: "fixed", value: -500, reason: "" }, 6000)).toBe(0);
    expect(discountCentsFor({ mode: "percent", value: NaN, reason: "" }, 6000)).toBe(0);
  });

  it("guarda el motivo recortado, porque sin motivo un −$5 no se puede auditar", () => {
    const r = recalcOrder(pedido(), CAT, [{ productId: "cf", qty: 1 }], {
      mode: "fixed",
      value: 500,
      reason: "  se retrasó la horneada  ",
    });
    expect(r.discountReason).toBe("se retrasó la horneada");
    const largo = recalcOrder(pedido(), CAT, [{ productId: "cf", qty: 1 }], {
      mode: "fixed",
      value: 500,
      reason: "x".repeat(MAX_REASON_LEN + 50),
    });
    expect(largo.discountReason.length).toBe(MAX_REASON_LEN);
  });
});

describe("el motivo al conservar o cambiar un descuento", () => {
  it.each([undefined, null, "", "  "])("conserva un descuento anterior sin pedirle un motivo nuevo (%s)", discountReason => {
    expect(missingDiscountReason(
      { discountCents: 300, discountReason },
      { discountCents: 300, discountReason: "" }
    )).toBe(false);
  });

  it.each([0, 300, 700])("exige motivo al cambiar de %i a 500 centavos", discountCents => {
    expect(missingDiscountReason(
      { discountCents, discountReason: null },
      { discountCents: 500, discountReason: "  " }
    )).toBe(true);
  });

  it("no permite borrar un motivo guardado mientras se conserva el descuento", () => {
    expect(missingDiscountReason(
      { discountCents: 300, discountReason: "Compensación por demora" },
      { discountCents: 300, discountReason: "" }
    )).toBe(true);
  });

  it("permite quitar el descuento y su motivo", () => {
    expect(missingDiscountReason(
      { discountCents: 300, discountReason: "Compensación por demora" },
      { discountCents: 0, discountReason: "" }
    )).toBe(false);
  });

  it("permite un descuento nuevo cuando tiene motivo", () => {
    expect(missingDiscountReason(
      { discountCents: 0, discountReason: null },
      { discountCents: 300, discountReason: "  Compensación por demora  " }
    )).toBe(false);
  });

  it("compara el descuento efectivo cuando se expresa como porcentaje", () => {
    const o = pedido({ items: [linea("cf", 1)], totalCents: 2700, discountCents: 300 });
    const discount: EditDiscount = { mode: "percent", value: 10, reason: "" };
    const mismo = recalcOrder(o, CAT, [{ productId: "cf", qty: 1 }], discount);
    expect(missingDiscountReason(o, mismo)).toBe(false);
    const ampliado = recalcOrder(o, CAT, [{ productId: "cf", qty: 2 }], discount);
    expect(missingDiscountReason(o, ampliado)).toBe(true);
  });
});

describe("el recargo por tarjeta", () => {
  // Ese dinero ya se lo quedó Stripe en el cobro original. Recalcularlo sobre
  // el total nuevo sería inventar un cargo que nadie hizo.
  it("no se recalcula en un pedido ya pagado", () => {
    const o = pedido({ cardFeeCents: 174, paymentStatus: "paid" });
    const r = recalcOrder(o, CAT, [{ productId: "cf", qty: 4 }], SIN, 3);
    expect(r.cardFeeCents).toBe(174);
    expect(r.totalCents).toBe(12000 + 174);
  });

  it("sí se recalcula si todavía no se pagó", () => {
    const o = pedido({ cardFeeCents: 87, paymentStatus: "pending" });
    const r = recalcOrder(o, CAT, [{ productId: "cf", qty: 2 }], SIN, 3);
    expect(r.cardFeeCents).toBe(180); // 3% de $60
  });

  it("a un pedido que nunca tuvo recargo no se le pone uno ahora", () => {
    const o = pedido({ cardFeeCents: 0, paymentStatus: "pending", paymentMethod: "zelle" });
    expect(recalcOrder(o, CAT, [{ productId: "cf", qty: 2 }], SIN, 3).cardFeeCents).toBe(0);
  });
});

describe("el delta de stock", () => {
  it("agregar saca, quitar devuelve, y lo que no cambió no aparece", () => {
    const o = pedido({ items: [linea("cf", 2), linea("dl", 12), linea("cp", 3)] });
    const r = recalcOrder(o, CAT, [
      { productId: "cf", qty: 3 }, // +1
      { productId: "dl", qty: 6 }, // −6
      { productId: "cp", qty: 3 }, // igual
    ], SIN);
    expect(r.stockDelta).toEqual({ cf: 1, dl: -6 });
  });

  it("una línea nueva sale entera, y una que se quita vuelve entera", () => {
    const o = pedido({ items: [linea("cf", 2)] });
    const r = recalcOrder(o, CAT, [{ productId: "dl", qty: 12 }], SIN);
    expect(r.stockDelta).toEqual({ cf: -2, dl: 12 });
  });

  it("no cambiar nada no mueve stock", () => {
    const o = pedido({ items: [linea("cf", 2), linea("dl", 12)] });
    const r = recalcOrder(o, CAT, [{ productId: "cf", qty: 2 }, { productId: "dl", qty: 12 }], SIN);
    expect(r.stockDelta).toEqual({});
  });

  it("las medias docenas no dejan polvo decimal", () => {
    const o = pedido({ items: [linea("cf", 1.5)] });
    expect(recalcOrder(o, CAT, [{ productId: "cf", qty: 1.5 }], SIN).stockDelta).toEqual({});
    expect(recalcOrder(o, CAT, [{ productId: "cf", qty: 2 }], SIN).stockDelta).toEqual({ cf: 0.5 });
  });
});

describe("qué pasa con el dinero", () => {
  it("si no está pagado, no pasa nada: todavía no se movió dinero", () => {
    expect(paymentOutcome(pedido({ paymentStatus: "pending", totalCents: 6000 }), 9000)).toEqual({ kind: "none" });
    expect(paymentOutcome(pedido({ paymentStatus: "pending", totalCents: 6000 }), 3000)).toEqual({ kind: "none" });
  });

  it("si baja, se le devuelve la diferencia", () => {
    expect(paymentOutcome(pedido({ totalCents: 6000 }), 4500)).toEqual({ kind: "refund", cents: 1500 });
  });

  it("si sube, NO se cobra: queda anotado lo que debe", () => {
    // A nadie se le carga más dinero sin que lo autorice.
    expect(paymentOutcome(pedido({ totalCents: 6000 }), 7200)).toEqual({ kind: "due", cents: 1200 });
  });

  it("si queda igual, no se toca nada", () => {
    expect(paymentOutcome(pedido({ totalCents: 6000 }), 6000)).toEqual({ kind: "none" });
  });

  it("cuenta contra lo pagado DE NETO, no contra el total de la factura", () => {
    // Un pedido de $60 con $20 ya reembolsados: el cliente tiene puestos $40.
    const o = pedido({ totalCents: 6000, refundedCents: 2000 });
    expect(paymentOutcome(o, 4000)).toEqual({ kind: "none" });
    expect(paymentOutcome(o, 3000)).toEqual({ kind: "refund", cents: 1000 });
    expect(paymentOutcome(o, 5000)).toEqual({ kind: "due", cents: 1000 });
  });

  // Esto es lo que obligó a que exista `chargedCents`. Editar reescribe
  // `totalCents`, así que después de la primera edición la factura y el cobro
  // ya no son la misma cifra: sin anotar el cobro, la diferencia devuelta se
  // descontaba una segunda vez y el pedido pedía otro reembolso solo.
  it("editar dos veces no reembolsa dos veces", () => {
    const o = pedido({ totalCents: 6000 });
    expect(paymentOutcome(o, 4500)).toEqual({ kind: "refund", cents: 1500 });
    // Así queda guardado tras esa primera edición: la factura baja a $45, se
    // devolvieron $15, y queda anotado que lo cobrado fueron $60.
    const despues = pedido({ totalCents: 4500, refundedCents: 1500, chargedCents: 6000 });
    expect(netPaidCents(despues)).toBe(4500);
    expect(paymentOutcome(despues, 4500)).toEqual({ kind: "none" });
    // Y una tercera edición sigue contando bien.
    expect(paymentOutcome(despues, 3000)).toEqual({ kind: "refund", cents: 1500 });
  });

  it("subir después de haber bajado cuenta contra lo cobrado, no contra la factura", () => {
    // Pagó $60, se le devolvieron $15 (factura $45). Si ahora sube a $50,
    // sólo debe $5 — no $50.
    const o = pedido({ totalCents: 4500, refundedCents: 1500, chargedCents: 6000 });
    expect(paymentOutcome(o, 5000)).toEqual({ kind: "due", cents: 500 });
  });

  it("la deuda es absoluta, no se acumula sola", () => {
    // Pagó $60. Si el pedido va por $80 debe $20; si luego sube a $90 debe $30
    // en total, no $20 + $30. Por eso cada edición la recalcula entera.
    expect(paymentOutcome(pedido({ totalCents: 6000 }), 8000)).toEqual({ kind: "due", cents: 2000 });
    const conDeuda = pedido({ totalCents: 8000, chargedCents: 6000, balanceDueCents: 2000 });
    expect(paymentOutcome(conDeuda, 9000)).toEqual({ kind: "due", cents: 3000 });
  });

  it("sin `chargedCents` anotado, lo cobrado es el total: un pedido sin editar", () => {
    expect(chargedCentsOf(pedido({ totalCents: 6000 }))).toBe(6000);
    expect(chargedCentsOf(pedido({ totalCents: 4500, chargedCents: 6000 }))).toBe(6000);
  });
});

describe("qué líneas cambiaron", () => {
  it("nombra lo que subió, lo que bajó, lo que entró y lo que salió", () => {
    const antes = [linea("cf", 2), linea("dl", 12)];
    const despues = [linea("cf", 3), linea("cp", 6)];
    const ch = lineChanges(antes, despues);
    const byId = Object.fromEntries(ch.map((c) => [c.productId, c]));
    expect(byId.cf).toMatchObject({ before: 2, after: 3 });
    expect(byId.dl).toMatchObject({ before: 12, after: 0 });
    expect(byId.cp).toMatchObject({ before: 0, after: 6 });
    expect(byId.cf.name).toBe(CF.nameEs);
    expect(byId.dl.name).toBe(DL.nameEs);
  });

  it("sin cambios, la lista está vacía", () => {
    const items = [linea("cf", 2)];
    expect(lineChanges(items, items)).toEqual([]);
  });
});

describe("cambiar de retiro a domicilio, y al revés", () => {
  it("pasar a domicilio suma el envío al total", () => {
    const r = recalcOrder(
      pedido({ fulfillment: "pickup", deliveryFeeCents: 0 }),
      CAT,
      [{ productId: "cf", qty: 1 }],
      SIN,
      0,
      { fulfillment: "delivery", deliveryFeeCents: 1000 }
    );
    expect(r.fulfillment).toBe("delivery");
    expect(r.deliveryFeeCents).toBe(1000);
    expect(r.totalCents).toBe(r.itemsCents + 1000);
  });

  it("pasar a retiro borra el envío", () => {
    const r = recalcOrder(
      pedido({ fulfillment: "delivery", deliveryFeeCents: 1000 }),
      CAT,
      [{ productId: "cf", qty: 1 }],
      SIN,
      0,
      { fulfillment: "pickup", deliveryFeeCents: 1000 }
    );
    expect(r.fulfillment).toBe("pickup");
    expect(r.deliveryFeeCents).toBe(0);
    expect(r.totalCents).toBe(r.itemsCents);
  });

  it("sin cambio de entrega, el envío se queda exactamente donde estaba", () => {
    // Editar productos no recalcula lo que cuesta llevarlo: ese viaje ya se
    // acordó, y recalcularlo movería dinero que nadie pidió mover.
    const r = recalcOrder(
      pedido({ fulfillment: "delivery", deliveryFeeCents: 1000 }),
      CAT,
      [{ productId: "cf", qty: 3 }]
    );
    expect(r.deliveryFeeCents).toBe(1000);
  });

  it("un pedido sin fulfillment guardado no pierde su envío al editarlo", () => {
    // Los documentos viejos, de antes de que el campo existiera. Derivar la
    // entrega del pedido les borraba el envío: dinero perdido sin pedirlo.
    const r = recalcOrder(
      pedido({ deliveryFeeCents: 1000, fulfillment: undefined as never }),
      CAT,
      [{ productId: "cf", qty: 1 }]
    );
    expect(r.deliveryFeeCents).toBe(1000);
  });

  it("el descuento no se come el envío al pasar a domicilio", () => {
    const r = recalcOrder(
      pedido({ fulfillment: "pickup", deliveryFeeCents: 0 }),
      CAT,
      [{ productId: "cf", qty: 1 }],
      { mode: "percent", value: 100, reason: "todo gratis" },
      0,
      { fulfillment: "delivery", deliveryFeeCents: 1000 }
    );
    // Se descuenta la mercadería, no el viaje.
    expect(r.totalCents).toBe(1000);
  });

  it("un envío negativo o roto cuenta como cero, no como NaN", () => {
    const r = recalcOrder(
      pedido({ fulfillment: "pickup", deliveryFeeCents: 0 }),
      CAT,
      [{ productId: "cf", qty: 1 }],
      SIN,
      0,
      { fulfillment: "delivery", deliveryFeeCents: -500 }
    );
    expect(r.deliveryFeeCents).toBe(0);
    expect(Number.isFinite(r.totalCents)).toBe(true);
  });

  it("pasar a domicilio en un pedido PAGADO deja la diferencia por cobrar", () => {
    // La regla de siempre: a nadie se le cobra más sin que lo autorice.
    const pagado = pedido({ paymentStatus: "paid", fulfillment: "pickup", deliveryFeeCents: 0 });
    const r = recalcOrder(pagado, CAT, [{ productId: "cf", qty: 1 }], SIN, 0, {
      fulfillment: "delivery",
      deliveryFeeCents: 1000,
    });
    const out = paymentOutcome({ ...pagado, totalCents: r.itemsCents }, r.totalCents);
    expect(out).toEqual({ kind: "due", cents: 1000 });
  });

  it("pasar a retiro en un pedido PAGADO devuelve el envío", () => {
    const pagado = pedido({ paymentStatus: "paid", fulfillment: "delivery", deliveryFeeCents: 1000 });
    const r = recalcOrder(pagado, CAT, [{ productId: "cf", qty: 1 }], SIN, 0, {
      fulfillment: "pickup",
      deliveryFeeCents: 1000,
    });
    const out = paymentOutcome({ ...pagado, totalCents: r.itemsCents + 1000 }, r.totalCents);
    expect(out).toEqual({ kind: "refund", cents: 1000 });
  });
});
