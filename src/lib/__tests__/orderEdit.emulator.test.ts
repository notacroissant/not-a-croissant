import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * Editar un pedido, contra un Firestore de verdad (el emulador).
 *
 * Se salta solo cuando no hay emulador, para que `npm run test` siga siendo un
 * comando sin dependencias. Para correrlo:
 *
 *   java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-*.jar \
 *        --host=127.0.0.1 --port=8080 &
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 \
 *   FIREBASE_ADMIN_PROJECT_ID=nac-emu \
 *   FIREBASE_ADMIN_CLIENT_EMAIL=emu@nac-emu.iam.gserviceaccount.com \
 *   FIREBASE_ADMIN_PRIVATE_KEY="$(openssl genrsa 2048)" \
 *   npx vitest run src/lib/__tests__/orderEdit.emulator.test.ts
 *
 * Lo que sólo se comprueba aquí, y no con una función pura: que el stock quede
 * exactamente donde debe DESPUÉS de escribir, y —lo importante— que un aumento
 * sin mercadería no cambie NADA. Esa segunda parte es una transacción real
 * abortando: ningún doble la reproduce, y es justo el caso en el que un fallo
 * dejaría el pedido diciendo una cosa y el stock otra.
 */
const HAY_EMULADOR = !!process.env.FIRESTORE_EMULATOR_HOST;

const refundsCreate = vi.fn(async () => ({ id: "re_test" }));
vi.mock("@/lib/stripe", () => ({ stripe: { refunds: { create: refundsCreate } } }));

const sendEmail = vi.fn(async () => ({ ok: true }));
vi.mock("@/lib/email", () => ({
  sendEmail,
  orderEditedEmail: (orderNum: string) => ({ subject: orderNum, preview: "", body: "", locale: "es" }),
}));

vi.mock("@/lib/firebase/admin", async () => {
  const real = await vi.importActual<typeof import("@/lib/firebase/admin")>("@/lib/firebase/admin");
  return { ...real, verifyAdmin: async () => ({ uid: "admin1", email: "obrador@example.com" }) };
});

import { CATALOG_BY_ID, lineTotalCents } from "../catalog";
import type { Order, OrderItem } from "../types";

let db: FirebaseFirestore.Firestore;
let POST: (req: Request) => Promise<Response>;

const ORDER_ID = "order-edit-emu";

function linea(id: string, qty: number): OrderItem {
  const p = CATALOG_BY_ID[id];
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

async function sembrar(items: OrderItem[], stock: Record<string, number | null>, over: Partial<Order> = {}) {
  const total = items.reduce((a, i) => a + i.lineTotalCents, 0);
  await db.doc(`orders/${ORDER_ID}`).set({
    orderNum: "#0001",
    userId: "u1",
    customerName: "Ana",
    customerEmail: "",
    items,
    status: 0,
    fulfillment: "pickup",
    pickupDate: null,
    confirmedDate: null,
    dateConfirmedAt: null,
    address: null,
    customerPhone: null,
    deliveryFeeCents: 0,
    totalCents: total,
    dozens: 0,
    paymentMethod: "cash",
    paymentStatus: "pending",
    stripePaymentIntentId: null,
    zelleProofUrl: null,
    zelleMarkedSentAt: null,
    adminNote: null,
    refundedCents: 0,
    cancelledAt: null,
    notes: null,
    createdAt: Date.now(),
    ...over,
  });
  for (const [id, s] of Object.entries(stock)) {
    // `stock: null` = un producto que existe pero NO lleva la cuenta.
    await db.doc(`products/${id}`).set({ stock: s }, { merge: true });
  }
}

const editar = (body: Record<string, unknown>) =>
  POST(
    new Request("http://x/api/admin/orders/edit", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
      body: JSON.stringify({ orderId: ORDER_ID, ...body }),
    })
  );

const stockDe = async (id: string) => (await db.doc(`products/${id}`).get()).data()?.stock;
const pedido = async () => (await db.doc(`orders/${ORDER_ID}`).get()).data() as Order;

beforeAll(async () => {
  if (!HAY_EMULADOR) return;
  const { adminDb } = await import("../firebase/admin");
  db = adminDb();
  ({ POST } = await import("@/app/api/admin/orders/edit/route"));
});

beforeEach(async () => {
  if (!HAY_EMULADOR) return;
  refundsCreate.mockClear();
  await db.doc(`orders/${ORDER_ID}`).delete().catch(() => {});
  for (const id of Object.keys(CATALOG_BY_ID)) await db.doc(`products/${id}`).delete().catch(() => {});
});

describe.skipIf(!HAY_EMULADOR)("editar un pedido contra Firestore", () => {
  it("agregar saca del stock y quitar lo devuelve, en la misma edición", async () => {
    await sembrar([linea("cf", 2), linea("dl", 12)], { cf: 10, dl: 40 });
    const res = await editar({ items: [{ productId: "cf", qty: 5 }, { productId: "dl", qty: 6 }] });
    expect(res.status).toBe(200);
    expect(await stockDe("cf")).toBe(7); // −3
    expect(await stockDe("dl")).toBe(46); // +6
    const o = await pedido();
    expect(o.totalCents).toBe(lineTotalCents(CATALOG_BY_ID.cf, 5) + lineTotalCents(CATALOG_BY_ID.dl, 6));
    expect(o.items.map((i) => i.qty).sort()).toEqual([5, 6]);
  });

  // Lo que de verdad importa: si una línea no se puede servir, NO se aplica
  // ninguna de las otras. Media edición guardada es peor que ninguna.
  it("un aumento sin mercadería no cambia NADA: ni el pedido ni el stock", async () => {
    await sembrar([linea("cf", 2), linea("dl", 12)], { cf: 1, dl: 40 });
    const antes = await pedido();
    const res = await editar({ items: [{ productId: "cf", qty: 9 }, { productId: "dl", qty: 6 }] });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("Clásicas fresh");
    expect(await stockDe("cf")).toBe(1);
    expect(await stockDe("dl")).toBe(40); // la línea que SÍ cabía tampoco se movió
    expect((await pedido()).totalCents).toBe(antes.totalCents);
    expect((await pedido()).items.length).toBe(2);
  });

  it("un producto sin cuenta de stock no estorba a los que sí la llevan", async () => {
    await sembrar([linea("cf", 2), linea("dl", 12)], { cf: 10, dl: null });
    const res = await editar({ items: [{ productId: "cf", qty: 3 }, { productId: "dl", qty: 24 }] });
    expect(res.status).toBe(200);
    expect(await stockDe("cf")).toBe(9);
    expect(await stockDe("dl")).toBe(null);
  });

  it("quitar una línea entera devuelve todo lo suyo", async () => {
    await sembrar([linea("cf", 2), linea("dl", 12)], { cf: 10, dl: 40 });
    await editar({ items: [{ productId: "cf", qty: 2 }] });
    expect(await stockDe("dl")).toBe(52);
    expect((await pedido()).items.map((i) => i.productId)).toEqual(["cf"]);
  });

  it("bajar un pedido pagado con tarjeta devuelve la diferencia y anota lo cobrado", async () => {
    await sembrar([linea("cf", 2)], { cf: 10 }, {
      paymentMethod: "card",
      paymentStatus: "paid",
      stripePaymentIntentId: "pi_test",
    });
    const res = await editar({ items: [{ productId: "cf", qty: 1 }] });
    expect(res.status).toBe(200);
    expect(refundsCreate).toHaveBeenCalledWith({ payment_intent: "pi_test", amount: 3000 });
    const o = await pedido();
    expect(o.totalCents).toBe(3000);
    expect(o.refundedCents).toBe(3000);
    expect(o.chargedCents).toBe(6000); // la factura bajó; lo cobrado queda anotado
    expect(o.balanceDueCents).toBe(0);
    // Y volver a guardar lo mismo no devuelve una segunda vez.
    refundsCreate.mockClear();
    const otra = await editar({ items: [{ productId: "cf", qty: 1 }] });
    expect((await otra.json()).unchanged).toBe(true);
    expect(refundsCreate).not.toHaveBeenCalled();
  });

  it("subir un pedido pagado NO cobra: deja la diferencia anotada", async () => {
    await sembrar([linea("cf", 1)], { cf: 10 }, {
      paymentMethod: "card",
      paymentStatus: "paid",
      stripePaymentIntentId: "pi_test",
    });
    const res = await editar({ items: [{ productId: "cf", qty: 3 }] });
    expect(res.status).toBe(200);
    expect(refundsCreate).not.toHaveBeenCalled();
    const o = await pedido();
    expect(o.totalCents).toBe(9000);
    expect(o.balanceDueCents).toBe(6000);
    expect(o.paymentStatus).toBe("paid");
  });

  it("el descuento baja el total y guarda su motivo", async () => {
    await sembrar([linea("cf", 2)], { cf: 10 });
    const res = await editar({
      items: [{ productId: "cf", qty: 2 }],
      discount: { mode: "percent", value: 10, reason: "se retrasó la horneada" },
    });
    expect(res.status).toBe(200);
    const o = await pedido();
    expect(o.discountCents).toBe(600);
    expect(o.totalCents).toBe(5400);
    expect(o.discountReason).toBe("se retrasó la horneada");
  });

  it("un descuento sin motivo no se guarda", async () => {
    await sembrar([linea("cf", 2)], { cf: 10 });
    const res = await editar({ items: [{ productId: "cf", qty: 2 }], discount: { mode: "fixed", value: 500, reason: "  " } });
    expect(res.status).toBe(400);
    expect((await pedido()).totalCents).toBe(6000);
  });

  it("vaciar el pedido se rechaza y manda a Cancelar", async () => {
    await sembrar([linea("cf", 2)], { cf: 10 });
    const res = await editar({ items: [] });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("cancél");
    expect(await stockDe("cf")).toBe(10);
  });

  // El error caro que esto evita: tocar la cantidad de un pedido de un café y
  // que se repreciara solo a precio de mostrador. Aquí se comprueba de punta a
  // punta, con el precio mayorista guardado en el documento del producto.
  it("un pedido mayorista se sigue editando a precio mayorista", async () => {
    await sembrar([{ ...linea("cf", 2), lineTotalCents: 4400, unitPriceCents: 2200 }], {}, {
      wholesale: true,
      totalCents: 4400,
    });
    await db.doc("products/cf").set({ stock: 100, wholesalePriceCents: 2200 }, { merge: true });
    const res = await editar({ items: [{ productId: "cf", qty: 10 }] });
    expect(res.status).toBe(200);
    const o = await pedido();
    expect(o.totalCents).toBe(22000); // 10 × $22, no 10 × $30
    expect(o.items[0].unitPriceCents).toBe(2200);
  });

  it("un pedido normal NO se cuela en la lista mayorista", async () => {
    await sembrar([linea("cf", 2)], {});
    await db.doc("products/cf").set({ stock: 100, wholesalePriceCents: 2200 }, { merge: true });
    const res = await editar({ items: [{ productId: "cf", qty: 10 }] });
    expect(res.status).toBe(200);
    expect((await pedido()).totalCents).toBe(30000);
  });

  it("un pedido cancelado no se edita", async () => {
    await sembrar([linea("cf", 2)], { cf: 10 }, { cancelledAt: Date.now() });
    const res = await editar({ items: [{ productId: "cf", qty: 5 }] });
    expect(res.status).toBe(409);
    expect(await stockDe("cf")).toBe(10);
  });

  describe("cambiar de retiro a domicilio, y al revés", () => {
    it("pasar a domicilio guarda la dirección, el envío y el total nuevo", async () => {
      await db.doc("config/store").set({ deliveryFeeCents: 700 }, { merge: true });
      await sembrar([linea("cf", 1)], { cf: null });
      const antes = (await pedido()).totalCents;
      const res = await editar({
        items: [{ productId: "cf", qty: 1 }],
        fulfillment: "delivery",
        address: { line1: "120 Bedford Ave", city: "Brooklyn", zip: "11211" },
      });
      expect(res.status).toBe(200);
      const o = await pedido();
      expect(o.fulfillment).toBe("delivery");
      expect(o.address?.line1).toBe("120 Bedford Ave");
      expect(o.deliveryFeeCents).toBe(700);
      expect(o.totalCents).toBe(antes + 700);
    });

    it("sin dirección no lo pasa a domicilio, y no cambia nada", async () => {
      await sembrar([linea("cf", 1)], { cf: null });
      const res = await editar({ items: [{ productId: "cf", qty: 1 }], fulfillment: "delivery" });
      expect(res.status).toBe(400);
      expect((await pedido()).fulfillment).toBe("pickup");
    });

    it("pasar a retiro quita el envío y BORRA la dirección", async () => {
      // Un pedido de retiro con dirección puesta acaba en la hoja de reparto.
      // El total sembrado incluye el envío, como en un pedido de verdad.
      await sembrar([linea("cf", 1)], { cf: null }, {
        fulfillment: "delivery",
        deliveryFeeCents: 700,
        totalCents: 3000 + 700,
        address: { line1: "120 Bedford Ave", line2: null, city: "Brooklyn", zip: "11211", instructions: null, lat: null, lng: null },
      });
      const antes = (await pedido()).totalCents;
      const res = await editar({ items: [{ productId: "cf", qty: 1 }], fulfillment: "pickup" });
      expect(res.status).toBe(200);
      const o = await pedido();
      expect(o.fulfillment).toBe("pickup");
      expect(o.deliveryFeeCents).toBe(0);
      expect(o.address).toBeNull();
      expect(o.totalCents).toBe(antes - 700);
    });

    it("un pedido que ya salió a reparto no se pasa a retiro", async () => {
      await sembrar([linea("cf", 1)], { cf: null }, {
        fulfillment: "delivery",
        status: 3,
        deliveryFeeCents: 700,
        address: { line1: "120 Bedford Ave", line2: null, city: "Brooklyn", zip: "11211", instructions: null, lat: null, lng: null },
      });
      const res = await editar({ items: [{ productId: "cf", qty: 1 }], fulfillment: "pickup" });
      expect(res.status).toBe(409);
      expect((await pedido()).fulfillment).toBe("delivery");
    });

    it("a un mayorista le cobra el envío escrito, no la tarifa de la casa", async () => {
      await db.doc("config/store").set({ deliveryFeeCents: 700 }, { merge: true });
      await sembrar([linea("cf", 1)], { cf: null }, { wholesale: true });
      const res = await editar({
        items: [{ productId: "cf", qty: 1 }],
        fulfillment: "delivery",
        address: { line1: "120 Bedford Ave", city: "Brooklyn", zip: "11211" },
        deliveryFeeCents: 2500,
      });
      expect(res.status).toBe(200);
      expect((await pedido()).deliveryFeeCents).toBe(2500);
    });

    it("un pedido PAGADO que pasa a domicilio queda debiendo el envío", async () => {
      // La regla de siempre: a nadie se le cobra más sin que lo autorice.
      await db.doc("config/store").set({ deliveryFeeCents: 700 }, { merge: true });
      await sembrar([linea("cf", 1)], { cf: null }, { paymentStatus: "paid", paymentMethod: "zelle" });
      const res = await editar({
        items: [{ productId: "cf", qty: 1 }],
        fulfillment: "delivery",
        address: { line1: "120 Bedford Ave", city: "Brooklyn", zip: "11211" },
      });
      expect(res.status).toBe(200);
      expect((await pedido()).balanceDueCents).toBe(700);
    });

    it("editar sin tocar la entrega no le mueve el envío", async () => {
      await sembrar([linea("cf", 1)], { cf: null }, {
        fulfillment: "delivery",
        deliveryFeeCents: 700,
        address: { line1: "120 Bedford Ave", line2: null, city: "Brooklyn", zip: "11211", instructions: null, lat: null, lng: null },
      });
      const res = await editar({ items: [{ productId: "cf", qty: 2 }] });
      expect(res.status).toBe(200);
      const o = await pedido();
      expect(o.deliveryFeeCents).toBe(700);
      expect(o.fulfillment).toBe("delivery");
    });
  });
});
