import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";

vi.mock("server-only", () => ({}));
const geography = vi.hoisted(() => ({ geocode: vi.fn() }));
vi.mock("@/lib/direccionServer", () => ({ comprobarDireccion: geography.geocode, textoDeDireccion: (a: object) => JSON.stringify(a) }));

/**
 * Editar un pedido, contra un Firestore de verdad (el emulador).
 *
 * Se salta solo cuando no hay emulador, para que `npm run test` siga siendo un
 * comando sin dependencias. Para correrlo:
 *
 *   npx firebase-tools emulators:exec --only firestore --project demo-nac-ci \
 *     --config firebase.test.json "npx vitest run src/lib/__tests__/orderEdit.emulator.test.ts"
 *
 * Lo que sólo se comprueba aquí, y no con una función pura: que el stock quede
 * exactamente donde debe DESPUÉS de escribir, y —lo importante— que un aumento
 * sin mercadería no cambie NADA. Esa segunda parte es una transacción real
 * abortando: ningún doble la reproduce, y es justo el caso en el que un fallo
 * dejaría el pedido diciendo una cosa y el stock otra.
 */
const HAY_EMULADOR = !!process.env.FIRESTORE_EMULATOR_HOST;

const refundsCreate = vi.fn(async (a: { amount: number; payment_intent: string }) => ({ id: "re_test", amount: a.amount, currency: "usd", payment_intent: a.payment_intent, status: "succeeded" }));
const cancelIntent = vi.fn(async (id: string) => ({ id, status: "canceled" }));
const retrieveIntent = vi.fn(async (id: string) => ({ id, status: "succeeded", currency: "usd", amount_received: 6000 }));
vi.mock("@/lib/stripe", () => ({ stripe: { refunds: { create: refundsCreate }, paymentIntents: { cancel: cancelIntent, retrieve: retrieveIntent } } }));

const sendEmail = vi.fn(async () => ({ ok: true }));
vi.mock("@/lib/email", () => ({
  sendEmail,
  refundEmail: () => ({ subject: "Test refund", body: "", locale: "es" }),
  orderEditedEmail: (orderNum: string) => ({ subject: orderNum, preview: "", body: "", locale: "es" }),
}));

vi.mock("@/lib/firebase/admin", async () => {
  const real = await vi.importActual<typeof import("@/lib/firebase/admin")>("@/lib/firebase/admin");
  return { ...real, adminDb: () => emulatorDb("order-edit"), verifyAdmin: async () => ({ uid: "admin1", email: "obrador@example.com" }) };
});

import { CATALOG_BY_ID, lineTotalCents } from "../catalog";
import type { Order, OrderItem } from "../types";
import { paymentOutcome } from "../orderEdit";

let db: FirebaseFirestore.Firestore;
let POST: (req: Request) => Promise<Response>;
let REFUND: (req: Request) => Promise<Response>;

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
  ({ POST: REFUND } = await import("@/app/api/orders/refund/route"));
});

beforeEach(async () => {
  if (!HAY_EMULADOR) return;
  geography.geocode.mockReset().mockResolvedValue({ precision: "aproximada", state: "NY", county: "New York County" });
  refundsCreate.mockClear(); cancelIntent.mockClear(); retrieveIntent.mockClear();
  await db.doc(`orders/${ORDER_ID}`).delete().catch(() => {});
  await db.doc("config/store").delete();
  for (const id of Object.keys(CATALOG_BY_ID)) await db.doc(`products/${id}`).delete().catch(() => {});
});

describe.skipIf(!HAY_EMULADOR)("geography changes preserve legacy orders", () => {
  const address = { line1: "12 Test St", city: "Queens", zip: "11385", line2: null, instructions: null, lat: null, lng: null };
  it("requires explicit approval to move a pickup to Queens and records the exception", async () => {
    await sembrar([linea("cf", 1)], { cf: 5 });
    geography.geocode.mockResolvedValue({ precision: "aproximada", state: "NY", county: "Queens County" });
    const edit = { items: [{ productId: "cf", qty: 1 }], fulfillment: "delivery", address };
    const before = await pedido();
    expect((await editar(edit)).status).toBe(400);
    expect(await pedido()).toEqual(before);
    expect((await editar({ ...edit, deliveryAreaException: true })).status).toBe(200);
    expect(await pedido()).toMatchObject({ fulfillment: "delivery", deliveryAreaException: true, address });
  });
  it("keeps an existing outside-area order editable without rechecking its unchanged address", async () => {
    await sembrar([linea("cf", 1)], { cf: 5 }, { fulfillment: "delivery", address, deliveryFeeCents: 700, totalCents: 3700, deliveryAreaException: true });
    geography.geocode.mockResolvedValue(null);
    expect((await editar({ items: [{ productId: "cf", qty: 2 }] })).status).toBe(200);
    expect(geography.geocode).not.toHaveBeenCalled();
    expect(await pedido()).toMatchObject({ address, deliveryAreaException: true, totalCents: 6700 });
  });
  it("does not reuse an old exception when the delivery street changes", async () => {
    await sembrar([linea("cf", 1)], { cf: 5 }, { fulfillment: "delivery", address, deliveryAreaException: true });
    geography.geocode.mockResolvedValue({ precision: "aproximada", state: "NY", county: "Queens County" });
    const before = await pedido();
    expect((await editar({ items: [{ productId: "cf", qty: 1 }], address: { ...address, line1: "14 Test St" } })).status).toBe(400);
    expect(await pedido()).toEqual(before);
  });
  it("removes the geographic exception when switching to pickup", async () => {
    await sembrar([linea("cf", 1)], { cf: 5 }, { fulfillment: "delivery", address, deliveryFeeCents: 700, totalCents: 3700, deliveryAreaException: true });
    expect((await editar({ items: [{ productId: "cf", qty: 1 }], fulfillment: "pickup" })).status).toBe(200);
    expect(await pedido()).toMatchObject({ fulfillment: "pickup", address: null, deliveryAreaException: false });
  });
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

  it.each(["card", "zelle"] as const)("reembolsar primero y editar después conserva cobro, saldo y stock sin devolver dos veces (%s)", async paymentMethod => {
    await sembrar([linea("cf", 2)], { cf: 10 }, {
      paymentMethod, paymentStatus: "paid", stripePaymentIntentId: paymentMethod === "card" ? "pi_test" : null,
    });
    const edit = { items: [{ productId: "cf", qty: 1 }] };
    expect(paymentOutcome(await pedido(), 3000)).toEqual({ kind: "refund", cents: 3000 });
    const blocked = await editar(edit);
    expect(blocked.status).toBe(409);
    expect((await blocked.json()).error).toContain("Reembolsar");
    expect(refundsCreate).not.toHaveBeenCalled();
    expect((await pedido()).totalCents).toBe(6000); expect(await stockDe("cf")).toBe(10);
    const response = await REFUND(new Request("http://test/api/orders/refund", {
      method: "POST", body: JSON.stringify({ orderId: ORDER_ID, amountCents: 3000, expectedRefundedCents: 0 }),
    }));
    expect(response.status).toBe(200);
    expect(paymentOutcome(await pedido(), 3000)).toEqual({ kind: "none" });
    expect((await editar(edit)).status).toBe(200);
    const o = await pedido();
    expect(o).toMatchObject({ totalCents: 3000, refundedCents: 3000, chargedCents: 6000, balanceDueCents: 0, paymentStatus: "paid" });
    expect(await stockDe("cf")).toBe(11);
    expect((await (await editar(edit)).json()).unchanged).toBe(true);
    expect(refundsCreate).toHaveBeenCalledTimes(paymentMethod === "card" ? 1 : 0);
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

  it.each([0, 300])("un descuento nuevo o modificado sin motivo no se guarda (antes: %i)", async discountCents => {
    await sembrar([linea("cf", 2)], { cf: 10 }, { totalCents: 6000 - discountCents, discountCents });
    const antes = await pedido();
    const res = await editar({ items: [{ productId: "cf", qty: 2 }], discount: { mode: "fixed", value: 500, reason: "  " } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("motivo");
    expect(await pedido()).toEqual(antes);
    expect(await stockDe("cf")).toBe(10);
  });

  it.each(["paid", "pending"] as const)("conserva un cupón sin motivo al añadir $10 de envío (%s)", async paymentStatus => {
    await db.doc("config/store").set({ deliveryFeeCents: 1000 });
    await sembrar([linea("cf", 1)], { cf: 10 }, {
      paymentStatus,
      paymentMethod: "zelle",
      totalCents: 2700,
      discountCents: 300,
      discountReason: null,
      couponCode: "ARGNY10",
    });

    const res = await editar({
      items: [{ productId: "cf", qty: 1 }],
      discount: { mode: "fixed", value: 300, reason: "" },
      fulfillment: "delivery",
      address: { line1: "10 Test St", city: "New York", zip: "11385" },
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      totalCents: 3700,
      outcome: paymentStatus === "paid" ? "due" : "none",
      outcomeCents: paymentStatus === "paid" ? 1000 : 0,
    });
    const o = await pedido();
    expect(o).toMatchObject({
      fulfillment: "delivery", totalCents: 3700, deliveryFeeCents: 1000,
      discountCents: 300, discountReason: null, couponCode: "ARGNY10", paymentStatus,
      balanceDueCents: paymentStatus === "paid" ? 1000 : 0,
      address: { line1: "10 Test St", city: "New York", zip: "11385" },
    });
    if (paymentStatus === "paid") expect(o.chargedCents).toBe(2700);
    else {
      expect(o.chargedCents).toBeUndefined();
      expect(o.paidAt).toBeUndefined();
    }
    expect(await stockDe("cf")).toBe(10);
    expect(refundsCreate).not.toHaveBeenCalled();
    expect(cancelIntent).not.toHaveBeenCalled();
  });

  it("guarda una edición que solo añade el motivo de un descuento existente", async () => {
    await sembrar([linea("cf", 1)], { cf: 10 }, {
      totalCents: 2700, discountCents: 300, discountReason: null, couponCode: "ARGNY10",
    });
    const res = await editar({
      items: [{ productId: "cf", qty: 1 }],
      discount: { mode: "fixed", value: 300, reason: "  Cupón ARGNY10  " },
    });
    expect(res.status).toBe(200);
    expect((await res.json()).unchanged).not.toBe(true);
    expect(await pedido()).toMatchObject({ totalCents: 2700, discountCents: 300, discountReason: "Cupón ARGNY10" });
    expect(await stockDe("cf")).toBe(10);
  });

  it("no borra el motivo guardado de un descuento positivo", async () => {
    await sembrar([linea("cf", 1)], { cf: 10 }, {
      totalCents: 2700, discountCents: 300, discountReason: "Compensación por demora",
    });
    const antes = await pedido();
    const res = await editar({
      items: [{ productId: "cf", qty: 1 }],
      discount: { mode: "fixed", value: 300, reason: "" },
    });
    expect(res.status).toBe(400);
    expect(await pedido()).toEqual(antes);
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
  it("no modifica el pedido si el subtotal mayorista ya no coincide", async () => {
    await sembrar([linea("cf", 2)], { cf: 100 }, { wholesale: true });
    await db.doc("products/cf").set({ wholesalePriceCents: 2500 }, { merge: true });
    const before = await pedido();
    const response = await editar({ items: [{ productId: "cf", qty: 3 }], expectedItemsCents: 9000 });
    expect(response.status).toBe(409);
    expect(await pedido()).toEqual(before);
  });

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

  it("un fallo al confirmar la edición revierte pedido y stock juntos", async () => {
    await sembrar([linea("cf", 2)], { cf: 10 });
    const original = db.runTransaction.bind(db);
    const spy = vi.spyOn(db, "runTransaction").mockImplementationOnce(async callback => original(async tx => {
      await callback(tx);
      throw new Error("Test: interrupted edit commit");
    }));
    try {
      expect((await editar({ items: [{ productId: "cf", qty: 3 }] })).status).toBe(500);
      expect(await stockDe("cf")).toBe(10);
      expect((await pedido()).totalCents).toBe(6000);
      expect((await pedido()).items[0].qty).toBe(2);
    } finally { spy.mockRestore(); }
  });

  it("dos ediciones simultáneas solo descuentan el stock de la edición ganadora", async () => {
    await sembrar([linea("cf", 2)], { cf: 10 });
    const responses = await Promise.all([
      editar({ items: [{ productId: "cf", qty: 3 }] }), editar({ items: [{ productId: "cf", qty: 4 }] }),
    ]);
    expect(responses.map(response => response.status).sort()).toEqual([200, 409]);
    const final = await pedido();
    expect(await stockDe("cf")).toBe(10 - (final.items[0].qty - 2));
    expect(final.totalCents).toBe(final.items[0].qty * 3000);
  }, 60000);

  it("una devolución reservada después de leer la edición impide guardar una edición vieja", async () => {
    await sembrar([linea("cf", 2)], { cf: 10 }, { paymentStatus: "paid", paymentMethod: "card", stripePaymentIntentId: "pi_test" });
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>(resolve => { entered = resolve; });
    const finish = new Promise<void>(resolve => { release = resolve; });
    refundsCreate.mockImplementationOnce(async args => {
      entered(); await finish;
      return { id: "re_test", amount: args.amount, currency: "usd", payment_intent: args.payment_intent, status: "succeeded" };
    });
    let pendingRefund: Promise<Response> | undefined;
    const catalog = await import("../firebase/catalogServer");
    const spy = vi.spyOn(catalog, "getCatalogById").mockImplementationOnce(async () => {
      pendingRefund = REFUND(new Request("http://test/api/orders/refund", {
        method: "POST", body: JSON.stringify({ orderId: ORDER_ID, amountCents: 1000, expectedRefundedCents: 0 }),
      }));
      await started;
      return CATALOG_BY_ID;
    });
    try {
      expect((await editar({ items: [{ productId: "cf", qty: 3 }] })).status).toBe(409);
      expect(await stockDe("cf")).toBe(10); expect((await pedido()).totalCents).toBe(6000);
    } finally { release(); spy.mockRestore(); }
    expect((await pendingRefund!).status).toBe(200);
    expect((await pedido()).refundedCents).toBe(1000);
    expect((await pedido()).totalCents).toBe(6000);
  }, 60000);

  it("un pendiente cancela su secreto antiguo antes de cambiar y guarda una referencia vacía", async () => {
    await sembrar([linea("cf", 2)], { cf: 10 }, { paymentMethod: "card", stripePaymentIntentId: "pi_pending" });
    expect((await editar({ items: [{ productId: "cf", qty: 3 }] })).status).toBe(200);
    expect(cancelIntent).toHaveBeenCalledWith("pi_pending", {}, expect.objectContaining({ idempotencyKey: expect.any(String) }));
    expect((await pedido()).stripePaymentIntentId).toBeNull();
    expect((await pedido()).totalCents).toBe(9000); expect(await stockDe("cf")).toBe(9);
  });

  it("si falta stock después de cancelar el secreto, conserva el pedido y no deja otro importe cobrable", async () => {
    await sembrar([linea("cf", 2)], { cf: 0 }, { paymentMethod: "card", stripePaymentIntentId: "pi_pending" });
    expect((await editar({ items: [{ productId: "cf", qty: 3 }] })).status).toBe(409);
    expect(cancelIntent).toHaveBeenCalledTimes(1);
    expect((await pedido()).totalCents).toBe(6000); expect(await stockDe("cf")).toBe(0);
    // The saved old ID is harmless: cancellation is terminal. A subsequent
    // edit/pay can recognize it instead of trying to charge another amount.
    cancelIntent.mockRejectedValueOnce(new Error("Test: already canceled"));
    retrieveIntent.mockResolvedValueOnce({ id: "pi_pending", status: "canceled", currency: "usd", amount_received: 0 });
    expect((await editar({ items: [{ productId: "cf", qty: 1 }] })).status).toBe(200);
    expect((await pedido()).stripePaymentIntentId).toBeNull(); expect(await stockDe("cf")).toBe(1);
  });

  it("un PI que puede estar cobrado bloquea la edición antes de tocar stock", async () => {
    await sembrar([linea("cf", 2)], { cf: 10 }, { paymentMethod: "card", stripePaymentIntentId: "pi_processing" });
    cancelIntent.mockRejectedValueOnce(new Error("Test: processing"));
    retrieveIntent.mockResolvedValueOnce({ id: "pi_processing", status: "processing", currency: "usd", amount_received: 0 });
    expect((await editar({ items: [{ productId: "cf", qty: 3 }] })).status).toBe(409);
    expect((await pedido()).totalCents).toBe(6000); expect(await stockDe("cf")).toBe(10);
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


describe.skipIf(!HAY_EMULADOR)('address-only edits', () => {
  const address = { line1: '10 Test St', line2: '2B', city: 'New York', zip: '10001', instructions: 'Ring bell', lat: 40.7, lng: -74 };
  it('saves the address without changing the delivery fee, quantities or stock, and clears stale coordinates', async () => {
    const items = [linea('cf', 1)];
    await sembrar(items, { cf: 10 }, { fulfillment: 'delivery', address, deliveryFeeCents: 500, totalCents: items[0].lineTotalCents + 500 });
    const res = await editar({ items: [{ productId: 'cf', qty: 1 }], address: { ...address, line1: '20 Test St', line2: '', instructions: '' } });
    expect(res.status).toBe(200); expect((await res.json()).unchanged).not.toBe(true);
    const o = await pedido();
    expect(o.address).toMatchObject({ line1: '20 Test St', line2: null, instructions: null, lat: null, lng: null });
    expect(o.fulfillment).toBe('delivery'); expect(o.deliveryFeeCents).toBe(500);
    expect(o.totalCents).toBe(items[0].lineTotalCents + 500); expect(o.items[0].qty).toBe(1); expect(await stockDe('cf')).toBe(10);
  });
  it('allows missing manual delivery details to be completed and rejects an explicit empty street', async () => {
    await sembrar([linea('cf', 1)], { cf: 10 }, { fulfillment: 'delivery', address: null });
    expect((await editar({ items: [{ productId: 'cf', qty: 1 }], address })).status).toBe(200);
    const before = await pedido();
    expect((await editar({ items: [{ productId: 'cf', qty: 1 }], address: { ...address, line1: '' } })).status).toBe(400);
    expect(await pedido()).toEqual(before);
  });
});

describe.skipIf(!HAY_EMULADOR)('private note write failures', () => {
  it('does not silently delete a note when its order is missing, and saves both records atomically', async () => {
    const { guardarNotaInterna } = await import('../notaInterna');
    const note = db.doc(`orderNotes/${ORDER_ID}`);
    await note.set({ note: 'Conservar' });
    await expect(guardarNotaInterna(ORDER_ID, '')).rejects.toThrow();
    expect((await note.get()).data()?.note).toBe('Conservar');
    await sembrar([linea('cf', 1)], { cf: 10 }, { adminNote: 'Legacy' });
    await guardarNotaInterna(ORDER_ID, '  Nueva nota  ');
    expect((await note.get()).data()?.note).toBe('Nueva nota'); expect((await pedido()).adminNote).toBeNull();
    await guardarNotaInterna(ORDER_ID, ''); expect((await note.get()).exists).toBe(false);
  });
});
