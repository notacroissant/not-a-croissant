import { describe, it, expect } from "vitest";
import { diaDeEntrega, eventoDeEntrega, idDeEvento, llevaEvento } from "../calendario";
import type { DeliveryAddress, Order } from "../types";

const DIR: DeliveryAddress = {
  line1: "120 Bedford Ave", line2: "3B", city: "Brooklyn", zip: "11211",
  instructions: "timbre roto, llamar", lat: null, lng: null,
};

function pedido(over: Partial<Order> = {}): Order {
  return {
    id: "abc123", orderNum: "#0042", userId: "manual",
    customerName: "Ana Belén", customerEmail: "ana@x.com", customerPhone: "(646) 555-1234",
    items: [{ productId: "cf", name: "Clásicas fresh", emoji: "🥐", unit: "dozen", qty: 2, unitPriceCents: 3000, lineTotalCents: 6000 }],
    status: 0, fulfillment: "delivery", address: DIR,
    pickupDate: "2026-08-27", confirmedDate: null, cancelledAt: null,
    totalCents: 6000, dozens: 2, paymentStatus: "paid", paymentMethod: "cash",
    notes: null, createdAt: 1, locale: "es",
    ...over,
  } as Order;
}

describe("idDeEvento", () => {
  it("es estable: el mismo pedido da siempre el mismo id", () => {
    // De esto depende todo: crear, actualizar y borrar son la misma operación
    // repetida sin miedo.
    expect(idDeEvento("abc123")).toBe(idDeEvento("abc123"));
  });

  it("pedidos distintos, ids distintos", () => {
    expect(idDeEvento("abc123")).not.toBe(idDeEvento("abc124"));
  });

  it("sólo usa los caracteres que Google acepta", () => {
    // base32hex: 0-9 y a-v. Con una mayúscula o una 'z', Google devuelve un 400
    // que no dice por qué.
    for (const id of ["ABC123", "aB-9_x", "ñandú", "0"]) {
      expect(idDeEvento(id)).toMatch(/^[0-9a-v]+$/);
    }
  });

  it("llega al mínimo de 5 caracteres que Google exige", () => {
    expect(idDeEvento("x").length).toBeGreaterThanOrEqual(5);
  });

  it("un id vacío no inventa un evento", () => {
    expect(idDeEvento("")).toBe("");
  });
});

describe("llevaEvento", () => {
  it("una entrega a domicilio con fecha, sí", () => {
    expect(llevaEvento(pedido())).toBe(true);
  });

  it("un pedido de retiro con fecha también aparece", () => {
    expect(llevaEvento(pedido({ fulfillment: "pickup" }))).toBe(true);
  });

  it("un pedido CANCELADO, no", () => {
    // Su evento se borra. Un evento que sigue ahí es una salida que alguien
    // puede hacer.
    expect(llevaEvento(pedido({ cancelledAt: 123 }))).toBe(false);
  });

  it("sin ninguna fecha, no", () => {
    expect(llevaEvento(pedido({ pickupDate: null, confirmedDate: null }))).toBe(false);
  });
});

describe("diaDeEntrega", () => {
  it("la fecha confirmada manda sobre la que pidió el cliente", () => {
    expect(diaDeEntrega(pedido({ pickupDate: "2026-08-27", confirmedDate: "2026-08-29" }))).toBe("2026-08-29");
  });

  it("sin confirmar, vale la pedida", () => {
    expect(diaDeEntrega(pedido())).toBe("2026-08-27");
  });

  it("una fecha rota no cuenta como fecha", () => {
    expect(diaDeEntrega(pedido({ pickupDate: "mañana", confirmedDate: null }))).toBeNull();
  });
});

describe("eventoDeEntrega", () => {
  it("el título dice a QUIÉN se le lleva", () => {
    // En la vista de mes de un teléfono se ve media línea: lo que hace falta
    // ver es el nombre, no un número de pedido que no dice nada sin abrirlo.
    const e = eventoDeEntrega(pedido())!;
    expect(e.summary).toContain("Ana Belén");
    expect(e.summary).toContain("#0042");
    expect(e.summary.indexOf("Ana")).toBeLessThan(e.summary.indexOf("#0042"));
  });

  it("la dirección va aparte, para que el calendario sepa llevarte", () => {
    const e = eventoDeEntrega(pedido())!;
    expect(e.location).toContain("120 Bedford Ave");
    expect(e.location).toContain("Brooklyn");
  });

  it("el detalle lleva teléfono, productos e indicaciones", () => {
    const e = eventoDeEntrega(pedido())!;
    expect(e.description).toContain("(646) 555-1234");
    expect(e.description).toContain("Clásicas fresh");
    expect(e.description).toContain("timbre roto");
  });

  it.each<Partial<Order>>([
    { paymentStatus: "pending", paymentMethod: "zelle", zelleProofUrl: "receipt" },
    { paymentStatus: "failed" },
    { paymentStatus: "refunded" },
    { balanceDueCents: 500 },
  ])("bloquea un evento de delivery sin pago completo: %j", changes => {
    expect(eventoDeEntrega(pedido({ confirmedDate: "2026-08-29", ...changes }))).toBeNull();
  });

  it("muestra el pago pendiente en pickups y el pago confirmado en deliveries", () => {
    expect(eventoDeEntrega(pedido({ fulfillment: "pickup", paymentStatus: "pending" }))?.description).toContain("SIN PAGAR");
    expect(eventoDeEntrega(pedido())?.description).toContain("Pagado");
  });

  it("es del día de la entrega, y sigue a la fecha confirmada", () => {
    expect(eventoDeEntrega(pedido())!.date).toBe("2026-08-27");
    expect(eventoDeEntrega(pedido({ confirmedDate: "2026-08-29" }))!.date).toBe("2026-08-29");
  });

  it("usa la franja guardada del delivery y la fecha confirmada", () => {
    const e = eventoDeEntrega(pedido({ confirmedDate: "2026-12-19", timeSlot: "morning", deliveryWindowStart: "09:00", deliveryWindowEnd: "12:00" }))!;
    expect(e.date).toBe("2026-12-19");
    expect(e.timeWindow).toEqual({ start: "09:00", end: "12:00" });
    expect(e.description).toContain("9:00 a. m. – 12:00 p. m. (Nueva York)");
  });

  it.each<Partial<Order>>([
    { fulfillment: "pickup" },
    { confirmedTimeSlot: "midday" },
    { deliveryWindowStart: undefined },
    { deliveryWindowEnd: "08:00" },
    { deliveryWindowEnd: "25:00" },
  ])("no inventa una hora para pickups, excepciones o franjas inválidas: %j", changes => {
    expect(eventoDeEntrega(pedido({ timeSlot: "morning", deliveryWindowStart: "09:00", deliveryWindowEnd: "12:00", ...changes }))!.timeWindow).toBeUndefined();
  });

  it("conserva una franja histórica distinta al default actual", () => {
    expect(eventoDeEntrega(pedido({ timeSlot: "morning", deliveryWindowStart: "10:30", deliveryWindowEnd: "13:30" }))!.timeWindow).toEqual({ start: "10:30", end: "13:30" });
  });

  it("los cancelados no dan evento, sean delivery o pickup", () => {
    expect(eventoDeEntrega(pedido({ fulfillment: "pickup", cancelledAt: 1 }))).toBeNull();
    expect(eventoDeEntrega(pedido({ cancelledAt: 1 }))).toBeNull();
  });

  it("distingue pickup y delivery por texto, icono y color", () => {
    const delivery = eventoDeEntrega(pedido())!;
    const pickup = eventoDeEntrega(pedido({ fulfillment: "pickup" }))!;
    expect(delivery.summary).toBe("🚚 DELIVERY · Ana Belén (#0042)");
    expect(pickup.summary).toBe("🛍️ PICKUP · Ana Belén (#0042)");
    expect(delivery.colorId).toBe("9");
    expect(pickup.colorId).toBe("10");
    expect(pickup.description).toContain("el cliente recoge");
    expect(pickup.id).toBe(delivery.id);
  });

  it("un pickup no muestra dirección ni instrucciones de delivery antiguas", () => {
    const pickup = eventoDeEntrega(pedido({ fulfillment: "pickup" }))!;
    expect(pickup.location).toBe("");
    expect(pickup.description).not.toContain("120 Bedford");
    expect(pickup.description).not.toContain("timbre roto");
    expect(pickup.description).toContain("(646) 555-1234");
    expect(pickup.description).toContain("Clásicas fresh");
  });

  it("un pickup sigue la fecha y franja confirmadas sin inventar hora", () => {
    const pickup = eventoDeEntrega(pedido({ fulfillment: "pickup", confirmedDate: "2026-08-29", timeSlot: "morning", confirmedTimeSlot: "midday" }))!;
    expect(pickup.date).toBe("2026-08-29");
    expect(pickup.description).toContain("Al mediodía");
    expect(eventoDeEntrega(pedido({ fulfillment: "pickup", pickupDate: null }))).toBeNull();
  });

  it("sin nombre no deja el título a medias", () => {
    expect(eventoDeEntrega(pedido({ customerName: "" }))!.summary).toContain("Cliente");
  });

  it("sin dirección guardada no rompe: el evento sigue existiendo", () => {
    // El pedido dice delivery pero le falta la dirección. El evento vale igual
    // —hay una entrega que hacer— y que esté vacío el sitio se ve al abrirlo.
    const e = eventoDeEntrega(pedido({ address: null }))!;
    expect(e).not.toBeNull();
    expect(e.location).toBe("");
  });

  it("el id del evento es el del pedido, siempre el mismo", () => {
    expect(eventoDeEntrega(pedido())!.id).toBe(idDeEvento("abc123"));
  });
});

