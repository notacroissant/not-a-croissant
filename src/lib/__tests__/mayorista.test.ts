import { describe, expect, it } from "vitest";

import {
  CATALOG_BY_ID,
  allowsHalfDozen,
  applyProductOverride,
  buildCatalog,
  hasWholesalePrice,
  lineTotalCents,
  missingWholesale,
  wholesaleById,
  wholesaleView,
} from "../catalog";
import { catalogFor, recalcOrder, NO_DISCOUNT } from "../orderEdit";
import type { Order, Product } from "../types";

const CF = CATALOG_BY_ID.cf; // por docena, $30, ½ a $15
const DL = CATALOG_BY_ID.dl; // por unidad, $4.75, docena $50

const mayorista = (p: Product, over: Partial<Product> = {}): Product => ({ ...p, ...over });

describe("la segunda lista de precios", () => {
  it("un producto sin precio mayorista vuelve tal cual", () => {
    // Lo prudente: inventar un descuento por omisión sería regalar mercadería
    // sin que nadie lo haya decidido.
    expect(hasWholesalePrice(CF)).toBe(false);
    expect(wholesaleView(CF)).toBe(CF);
    expect(lineTotalCents(wholesaleView(CF), 2)).toBe(6000);
  });

  it("con precio mayorista, la docena se cobra a la lista mayorista", () => {
    const p = mayorista(CF, { wholesalePriceCents: 2200 });
    expect(lineTotalCents(wholesaleView(p), 3)).toBe(6600);
  });

  it("la ½ docena mayorista sale a la mitad de la docena mayorista", () => {
    const p = mayorista(CF, { wholesalePriceCents: 2200 });
    const w = wholesaleView(p);
    expect(w.halfDozenPriceCents).toBe(1100);
    expect(lineTotalCents(w, 1.5)).toBe(2200 + 1100);
    // Y el escalón de media docena se conserva, o el "+" del pedido saltaría
    // de docena en docena justo en el cliente que compra por mitades.
    expect(allowsHalfDozen(w)).toBe(true);
  });

  it("un producto que NO se vende por mitades tampoco al por mayor", () => {
    const p = mayorista({ ...CF, halfDozenPriceCents: null }, { wholesalePriceCents: 2200 });
    expect(allowsHalfDozen(wholesaleView(p))).toBe(false);
  });

  it("el precio mayorista por docena manda sobre 12 × la unidad", () => {
    const p = mayorista(DL, { wholesalePriceCents: 350, wholesaleDozenPriceCents: 3600 });
    const w = wholesaleView(p);
    // 14 unidades = una docena a $36 + 2 sueltas a $3.50.
    expect(lineTotalCents(w, 14)).toBe(3600 + 700);
  });

  it("sin precio mayorista por docena, se cobran 12 × la unidad mayorista", () => {
    // El precio de docena NORMAL no se hereda: sería cobrarle al mayorista una
    // oferta de mostrador que nadie le prometió.
    const p = mayorista(DL, { wholesalePriceCents: 350 });
    const w = wholesaleView(p);
    expect(w.dozenPriceCents).toBe(null);
    expect(lineTotalCents(w, 12)).toBe(4200);
  });

  it("aplica la docena mayorista de rellenas aunque no haya tarifa para piezas sueltas", () => {
    const p = mayorista(DL, { wholesalePriceCents: null, wholesaleDozenPriceCents: 3600 });
    expect(lineTotalCents(wholesaleView(p), 12)).toBe(3600);
    expect(lineTotalCents(wholesaleView(p), 14)).toBe(3600 + 2 * DL.priceCents);
    expect(lineTotalCents(p, 12)).toBe(5000);
    expect(missingWholesale([p])).toEqual([]);
  });

  it("nombra los productos que se quedaron sin precio mayorista", () => {
    const lista: Product[] = [
      mayorista(CF, { wholesalePriceCents: 2200 }),
      DL,
      { ...CATALOG_BY_ID.cz, active: false }, // uno oculto no cuenta: no se vende
    ];
    expect(missingWholesale(lista).map((p) => p.id)).toEqual(["dl"]);
  });

  it("wholesaleById convierte el catálogo entero sin perder a nadie", () => {
    const byId = { cf: mayorista(CF, { wholesalePriceCents: 2200 }), dl: DL };
    const w = wholesaleById(byId);
    expect(Object.keys(w).sort()).toEqual(["cf", "dl"]);
    expect(w.cf.priceCents).toBe(2200);
    expect(w.dl.priceCents).toBe(DL.priceCents); // sin lista mayorista, el de siempre
  });
});

describe("el precio mayorista guardado en Firestore", () => {
  it("se lee del documento y se puede borrar", () => {
    const conPrecio = applyProductOverride(CF, { wholesalePriceCents: 2200, wholesaleDozenPriceCents: 0 });
    expect(conPrecio.wholesalePriceCents).toBe(2200);
    // Sin la rama de null, un precio mayorista puesto una vez no se podría quitar nunca.
    expect(applyProductOverride(conPrecio, { wholesalePriceCents: null }).wholesalePriceCents).toBe(null);
  });

  it("un cero o un negativo no se toman por precio", () => {
    expect(applyProductOverride(CF, { wholesalePriceCents: 0 }).wholesalePriceCents).toBeUndefined();
    expect(applyProductOverride(CF, { wholesalePriceCents: -500 }).wholesalePriceCents).toBeUndefined();
  });

  it("llega hasta el catálogo efectivo que usa el pedido", () => {
    const cat = buildCatalog({ cf: { wholesalePriceCents: 2200 } });
    const cf = cat.find((p) => p.id === "cf") as Product;
    expect(lineTotalCents(wholesaleView(cf), 1)).toBe(2200);
  });
});

describe("un pedido mayorista", () => {
  const pedido = (over: Partial<Order> = {}): Order =>
    ({
      id: "o", orderNum: "#1", userId: "manual", customerName: "Café", customerEmail: "",
      items: [], status: 0, fulfillment: "pickup", pickupDate: null, confirmedDate: null,
      dateConfirmedAt: null, address: null, customerPhone: null, deliveryFeeCents: 0,
      totalCents: 0, dozens: 0, paymentMethod: "cash", paymentStatus: "pending",
      stripePaymentIntentId: null, zelleProofUrl: null, zelleMarkedSentAt: null,
      adminNote: null, cancelledAt: null, notes: null, createdAt: 0, ...over,
    }) as Order;

  const CAT = { cf: mayorista(CF, { wholesalePriceCents: 2200 }), dl: DL };

  it("se edita con la lista mayorista, no con la de mostrador", () => {
    // Esto es lo que evita el error caro: tocar la cantidad de un pedido de un
    // café y que se repreciara solo a precio de tienda.
    const o = pedido({ wholesale: true });
    const r = recalcOrder(o, catalogFor(o, CAT), [{ productId: "cf", qty: 10 }], NO_DISCOUNT);
    expect(r.totalCents).toBe(22000);
  });

  it("un pedido normal sigue a precio de siempre", () => {
    const o = pedido();
    const r = recalcOrder(o, catalogFor(o, CAT), [{ productId: "cf", qty: 10 }], NO_DISCOUNT);
    expect(r.totalCents).toBe(30000);
  });

  it("el envío no se descuenta por ser mayorista", () => {
    const o = pedido({ wholesale: true, deliveryFeeCents: 1000, fulfillment: "delivery" });
    const r = recalcOrder(o, catalogFor(o, CAT), [{ productId: "cf", qty: 10 }], NO_DISCOUNT);
    expect(r.totalCents).toBe(22000 + 1000);
  });
});
