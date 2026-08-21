import { describe, it, expect } from "vitest";
import { fichasRapidas, buscarFichas, direccionCorta } from "../clienteConocido";
import type { DeliveryAddress, Order } from "../types";

function dir(line1: string, extra: Partial<DeliveryAddress> = {}): DeliveryAddress {
  return { line1, line2: null, city: "New York", zip: "10001", instructions: null, lat: null, lng: null, ...extra };
}

function pedido(p: Partial<Order> & { createdAt: number }): Order {
  return {
    id: "o" + p.createdAt,
    orderNum: "#1",
    userId: "manual",
    customerName: "Ana",
    customerEmail: "",
    customerPhone: null,
    items: [],
    totalCents: 1000,
    dozens: 1,
    status: 0,
    fulfillment: "pickup",
    address: null,
    paymentStatus: "pending",
    paymentMethod: "cash",
    date: "2026-08-21",
    locale: "es",
    ...p,
  } as Order;
}

describe("fichasRapidas", () => {
  it("arma una ficha por persona, no una por pedido", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com" }),
      pedido({ createdAt: 2, customerEmail: "ana@x.com" }),
      pedido({ createdAt: 3, customerEmail: "beto@x.com", customerName: "Beto" }),
    ]);
    expect(f).toHaveLength(2);
  });

  it("guarda la dirección del pedido de delivery", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Calle 1") }),
    ]);
    expect(f[0].address?.line1).toBe("Calle 1");
    expect(f[0].fulfillment).toBe("delivery");
  });

  it("se queda con la dirección MÁS NUEVA cuando se mudó", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Piso viejo") }),
      pedido({ createdAt: 9, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Piso nuevo") }),
    ]);
    expect(f[0].address?.line1).toBe("Piso nuevo");
  });

  it("no le importa el orden en que lleguen los pedidos", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 9, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Piso nuevo") }),
      pedido({ createdAt: 1, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Piso viejo") }),
    ]);
    expect(f[0].address?.line1).toBe("Piso nuevo");
  });

  it("conserva la dirección aunque el último pedido fuera de recoger", () => {
    // El caso que motiva todo: pidió a domicilio en junio, pasó a recoger en
    // julio, y en agosto vuelve a pedir a domicilio. Sigue viviendo donde vivía.
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Su casa") }),
      pedido({ createdAt: 5, customerEmail: "ana@x.com", fulfillment: "pickup" }),
    ]);
    expect(f[0].address?.line1).toBe("Su casa");
    // Pero su costumbre sí es la del último: recoger.
    expect(f[0].fulfillment).toBe("pickup");
  });

  it("un pedido de recoger sin dirección no borra la que había", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 5, customerEmail: "ana@x.com", fulfillment: "pickup" }),
      pedido({ createdAt: 1, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Su casa") }),
    ]);
    expect(f[0].address?.line1).toBe("Su casa");
  });

  it("recuerda lo que se le cobró de envío la última vez", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Su local"), deliveryFeeCents: 1500 }),
    ]);
    expect(f[0].deliveryFeeCents).toBe(1500);
  });

  it("el envío viaja pegado a la dirección: si cambia una, cambia el otro", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Local viejo"), deliveryFeeCents: 800 }),
      pedido({ createdAt: 9, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Local lejos"), deliveryFeeCents: 2500 }),
    ]);
    expect(f[0].address?.line1).toBe("Local lejos");
    expect(f[0].deliveryFeeCents).toBe(2500);
  });

  it("un envío gratis se recuerda como gratis, no como «nunca se le llevó»", () => {
    // Cero y null dicen cosas distintas: a este mayorista no se le cobra el
    // viaje, y el formulario tiene que traer 0, no quedarse vacío.
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Su local"), deliveryFeeCents: 0 }),
    ]);
    expect(f[0].deliveryFeeCents).toBe(0);
  });

  it("a quien nunca se le llevó no se le inventa un envío", () => {
    const f = fichasRapidas([pedido({ createdAt: 1, customerEmail: "ana@x.com", fulfillment: "pickup" })]);
    expect(f[0].deliveryFeeCents).toBeNull();
  });

  it("un delivery sin dirección guardada no cuenta como dirección", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com", fulfillment: "delivery", address: null }),
    ]);
    expect(f[0].address).toBeNull();
  });

  it("el contacto es el del último pedido", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com", customerPhone: "(212) 111-1111" }),
      pedido({ createdAt: 9, customerEmail: "ana@x.com", customerPhone: "(646) 999-9999" }),
    ]);
    expect(f[0].phone).toBe("(646) 999-9999");
  });

  it("un pedido viejo rescata el dato que al nuevo le falta", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com", customerPhone: "(212) 111-1111" }),
      pedido({ createdAt: 9, customerEmail: "ana@x.com", customerPhone: null }),
    ]);
    expect(f[0].phone).toBe("(212) 111-1111");
  });

  it("la lista de precios es la de la última vez", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 9, customerEmail: "ana@x.com", wholesale: true }),
      pedido({ createdAt: 1, customerEmail: "ana@x.com", wholesale: false }),
    ]);
    expect(f[0].wholesale).toBe(true);
  });

  it("deja de ser mayorista si el último pedido no lo fue", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com", wholesale: true }),
      pedido({ createdAt: 9, customerEmail: "ana@x.com", wholesale: false }),
    ]);
    expect(f[0].wholesale).toBe(false);
  });

  it("un pedido cancelado también deja su dirección", () => {
    // Que un pedido se cayera no cambia dónde vive quien lo hizo.
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "ana@x.com", fulfillment: "delivery", address: dir("Su casa"), cancelledAt: 2 }),
    ]);
    expect(f[0].address?.line1).toBe("Su casa");
  });

  it("el mismo teléfono con y sin formato es una sola persona", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerPhone: "2125551234", fulfillment: "delivery", address: dir("Su casa") }),
      pedido({ createdAt: 9, customerPhone: "(212) 555-1234" }),
    ]);
    expect(f).toHaveLength(1);
    expect(f[0].address?.line1).toBe("Su casa");
  });

  it("un pedido sin ningún contacto no crea ficha", () => {
    const f = fichasRapidas([pedido({ createdAt: 1, customerName: "", customerEmail: "", customerPhone: null })]);
    expect(f).toHaveLength(0);
  });

  it("ordena por quién pidió hace menos", () => {
    const f = fichasRapidas([
      pedido({ createdAt: 1, customerEmail: "vieja@x.com" }),
      pedido({ createdAt: 9, customerEmail: "nueva@x.com" }),
    ]);
    expect(f[0].email).toBe("nueva@x.com");
  });

  it("no deja escapar el dato interno de cuándo se tomó la dirección", () => {
    const f = fichasRapidas([pedido({ createdAt: 1, customerEmail: "ana@x.com" })]);
    expect(f[0]).not.toHaveProperty("dirAt");
  });
});

describe("buscarFichas", () => {
  const fichas = fichasRapidas([
    pedido({ createdAt: 1, customerName: "Ana Belén", customerEmail: "ana@x.com", customerPhone: "(646) 555-1234" }),
    pedido({ createdAt: 2, customerName: "Beto", customerEmail: "beto@y.com", customerPhone: "(212) 999-0000" }),
  ]);

  it("no busca con menos de dos letras", () => {
    expect(buscarFichas(fichas, "a")).toHaveLength(0);
  });

  it("encuentra por nombre", () => {
    expect(buscarFichas(fichas, "bel")[0].name).toBe("Ana Belén");
  });

  it("encuentra por email", () => {
    expect(buscarFichas(fichas, "beto@")[0].name).toBe("Beto");
  });

  it("encuentra por teléfono aunque se teclee sin formato", () => {
    // Guardado como "(646) 555-1234"; quien teclea "6465" tiene que dar con él.
    expect(buscarFichas(fichas, "6465")[0].name).toBe("Ana Belén");
  });

  it("encuentra por el final del teléfono", () => {
    expect(buscarFichas(fichas, "5551234")[0].name).toBe("Ana Belén");
  });

  it("no devuelve nada si no casa con nadie", () => {
    expect(buscarFichas(fichas, "zzz")).toHaveLength(0);
  });

  it("corta la lista para que no tape el formulario", () => {
    const muchas = fichasRapidas(
      Array.from({ length: 12 }, (_, i) => pedido({ createdAt: i + 1, customerEmail: `cliente${i}@x.com`, customerName: `Cliente ${i}` }))
    );
    expect(buscarFichas(muchas, "cliente")).toHaveLength(5);
  });
});

describe("direccionCorta", () => {
  it("resume calle y ciudad", () => {
    expect(direccionCorta(dir("120 Bedford Ave"))).toBe("120 Bedford Ave, New York");
  });

  it("no inventa nada si no hay dirección", () => {
    expect(direccionCorta(null)).toBe("");
  });

  it("aguanta una dirección a medias", () => {
    expect(direccionCorta(dir("", { city: "Queens" }))).toBe("Queens");
    expect(direccionCorta(dir("120 Bedford Ave", { city: "" }))).toBe("120 Bedford Ave");
  });
});
