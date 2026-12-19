import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";

vi.mock("server-only", () => ({}));
const geography = vi.hoisted(() => ({ geocode: vi.fn() }));
vi.mock("@/lib/direccionServer", () => ({ comprobarDireccion: geography.geocode, textoDeDireccion: (a: object) => JSON.stringify(a) }));

/**
 * El pedido manual contra un Firestore de verdad.
 *
 * Lo que se comprueba aquí es el envío, que es dinero: que a un mayorista se le
 * cobre lo que el obrador escribe —porque depende de dónde esté— y que a
 * cualquier otro se le siga cobrando la tarifa de la casa, la escriba quien la
 * escriba. La segunda mitad importa tanto como la primera: si un pedido normal
 * pudiera traer su propio envío, el importe del pedido dejaría de ser una
 * decisión del negocio.
 *
 * Para correrlo hace falta el emulador (ver orderEdit.emulator.test.ts).
 */
const HAY_EMULADOR = !!process.env.FIRESTORE_EMULATOR_HOST;

/**
 * Base de datos propia dentro del mismo emulador.
 *
 * Vitest corre los archivos en paralelo, y esta prueba escribe dos documentos
 * COMPARTIDOS —`config/store` y un producto del catálogo— que las otras pruebas
 * de emulador también usan. Sin separar, se pisaban entre ellas: el envío que
 * escribe una lo lee otra, y fallaban tres pruebas de editar pedidos que no
 * tienen nada que ver con esto.
 *
 * El emulador guarda cada proyecto por separado. El helper crea una aplicación
 * con nombre y proyecto demo exclusivos, sin credenciales de producción.
 */
vi.mock("@/lib/firebase/admin", async () => {
  const real = await vi.importActual<typeof import("@/lib/firebase/admin")>("@/lib/firebase/admin");
  return { ...real, adminDb: () => emulatorDb("pedido-manual"), verifyAdmin: async (header: string | null) => header === "Bearer t" ? { uid: "admin1", email: "obrador@example.com" } : null };
});

// Los correos no se mandan de verdad en una prueba.
vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async () => ({ ok: true })),
  orderConfirmEmail: () => ({ subject: "", html: "", text: "" }),
  statusChangeEmail: () => ({ subject: "", html: "", text: "" }),
}));

import type { Order } from "../types";

let db: FirebaseFirestore.Firestore;
let POST: (req: Request) => Promise<Response>;
let PREVIEW: (req: Request) => Promise<Response>;

const DIR = { line1: "120 Bedford Ave", line2: "", city: "Brooklyn", zip: "11211", instructions: "" };
/** La tarifa plana de la casa en esta prueba. */
const TARIFA_CASA = 700;

async function crear(body: Record<string, unknown>) {
  const res = await POST(
    new Request("http://x/api/admin/manual-order", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
      body: JSON.stringify({
        customerName: "Café Buenos Aires",
        customerEmail: "cafe@example.com",
        items: [{ productId: "cf", qty: 10 }],
        fulfillment: "delivery",
        address: DIR,
        date: "2026-08-22",
        ...body,
      }),
    })
  );
  const json = (await res.json().catch(() => ({}))) as { orderId?: string; error?: string };
  return { res, json };
}

async function pedidoCreado(id: string): Promise<Order> {
  return (await db.doc(`orders/${id}`).get()).data() as Order;
}

beforeAll(async () => {
  if (!HAY_EMULADOR) return;
  const { adminDb } = await import("../firebase/admin");
  db = adminDb();
  ({ POST } = await import("@/app/api/admin/manual-order/route"));
  ({ POST: PREVIEW } = await import("@/app/api/admin/manual-order/coupon-preview/route"));
});

beforeEach(async () => {
  if (!HAY_EMULADOR) return;
  geography.geocode.mockReset().mockResolvedValue({ precision: "aproximada", state: "NY", county: "Kings County" });
  await db.doc("config/store").set({ deliveryFeeCents: TARIFA_CASA });
  await db.doc("products/cf").set({
    id: "cf", nameEs: "Clásicas fresh", nameEn: "Classic", emoji: "🥐", unit: "dozen",
    priceCents: 3000, dozenPriceCents: 3000,
    // Con precio mayorista, para que el pedido se cargue a $22 la docena y el
    // total de abajo se pueda escribir a mano y comprobar.
    wholesalePriceCents: 2200, wholesaleDozenPriceCents: 2200,
    active: true, order: 1,
  });
});

afterEach(() => vi.restoreAllMocks());

describe.skipIf(!HAY_EMULADOR)("tarifa mayorista del pedido manual", () => {
  it("separa precio, autorización para preparar, entrega y cobro a plazo", async () => {
    const { kitchenConfig, productionSignature, toKitchenOrder } = await import("../kitchen");
    const { orderDue } = await import("../paymentTerms");
    const { porCobrar } = await import("../porCobrar");
    const paymentAgreement = { from: "delivery", days: 15 };
    const { res, json } = await crear({ wholesale: true, fulfillment: "pickup", paymentAgreement });
    expect(res.status).toBe(200);
    const order = await pedidoCreado(json.orderId!);
    expect(order).toMatchObject({ paymentDueDate: "2026-09-06", paymentStatus: "pending", totalCents: 22000 });
    const kitchen = (meta: { approvedSignature?: string }) => toKitchenOrder(order, meta, kitchenConfig(), "", "v1", "staff", false);
    expect(kitchen({}).approved).toBe(false);
    expect(kitchen({ approvedSignature: productionSignature(order) }).approved).toBe(true);
    const delivered: Order = { ...order, status: 4 };
    expect(porCobrar([delivered]).totalCents).toBe(22000);
    expect(orderDue({ ...delivered, paymentStatus: "paid" })).toBe(0);
    expect((await crear({ wholesale: false, fulfillment: "pickup", paymentAgreement })).res.status).toBe(400);
  });
  const items = [{ productId: "cz", qty: 1 }, { productId: "dl", qty: 14 }];
  it("guarda congeladas por docena y rellenas por docena y unidad al subtotal mostrado", async () => {
    await db.doc("products/cz").set({ priceCents: 3000, wholesalePriceCents: 2500 });
    await db.doc("products/dl").set({ priceCents: 475, wholesalePriceCents: 350, wholesaleDozenPriceCents: 3600 });
    const { res, json } = await crear({ items, wholesale: true, expectedItemsCents: 6800, fulfillment: "pickup" });
    expect(res.status).toBe(200);
    const order = await pedidoCreado(json.orderId!);
    expect(order.totalCents).toBe(6800);
    expect(order.items).toMatchObject([
      { productId: "cz", unitPriceCents: 2500, lineTotalCents: 2500 },
      { productId: "dl", unitPriceCents: 350, lineTotalCents: 4300 },
    ]);
  });
  it("no crea el pedido si cambió la tarifa al guardar", async () => {
    const before = (await db.collection("orders").get()).size;
    const { res } = await crear({ wholesale: true, expectedItemsCents: 30000 });
    expect(res.status).toBe(409);
    expect((await db.collection("orders").get()).size).toBe(before);
  });
});

describe.skipIf(!HAY_EMULADOR)("explicit staff delivery area exception", () => {
  it("rejects Queens by default, then saves an explicit NY exception with the order", async () => {
    geography.geocode.mockResolvedValue({ precision: "aproximada", state: "NY", county: "Queens County" });
    const before = (await db.collection("orders").get()).size;
    const rejected = await crear({});
    expect(rejected.res.status).toBe(400);
    expect((await db.collection("orders").get()).size).toBe(before);
    const accepted = await crear({ deliveryAreaException: true });
    expect(accepted.res.status).toBe(200);
    expect(await pedidoCreado(accepted.json.orderId!)).toMatchObject({ deliveryAreaException: true, paymentStatus: "pending" });
  });
  it.each([null, { state: "NJ", county: "Hudson County" }])("cannot authorize an unverified or out-of-state address: %j", async result => {
    geography.geocode.mockResolvedValue(result);
    const before = (await db.collection("orders").get()).size;
    expect((await crear({ deliveryAreaException: true })).res.status).toBe(result ? 400 : 503);
    expect((await db.collection("orders").get()).size).toBe(before);
  });
  it("uses configured zones without recording an unnecessary exception", async () => {
    await db.doc("config/store").update({ deliveryBoroughs: ["Queens"] });
    geography.geocode.mockResolvedValue({ precision: "aproximada", state: "NY", county: "Queens County" });
    const result = await crear({});
    expect(result.res.status).toBe(200);
    expect((await pedidoCreado(result.json.orderId!)).deliveryAreaException).toBe(false);
  });
  it("requires a boolean authorization, not a truthy string", async () => {
    expect((await crear({ deliveryAreaException: "true" })).res.status).toBe(400);
  });
});

describe.skipIf(!HAY_EMULADOR)("excepción de anticipación exclusiva de pedidos manuales", () => {
  it.each(["pickup", "delivery"])("permite al equipo crear un pedido %s para hoy", async fulfillment => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-19T17:00:00Z"));
    const { res, json } = await crear({ fulfillment, date: "2026-11-19" });
    expect(res.status).toBe(200);
    const order = await pedidoCreado(json.orderId!);
    expect(order).toMatchObject({ source: "manual", pickupDate: "2026-11-19", confirmedDate: "2026-11-19" });
  });

  it.each([null, "Bearer customer"])("rechaza la excepción sin autorización de equipo: %s", async authorization => {
    const before = (await db.collection("orders").get()).size;
    const response = await POST(new Request("http://x/api/admin/manual-order", {
      method: "POST", headers: authorization ? { Authorization: authorization } : {},
      body: JSON.stringify({ date: "2026-11-19", source: "manual" }),
    }));
    expect(response.status).toBe(403);
    expect((await db.collection("orders").get()).size).toBe(before);
  });
});

describe.skipIf(!HAY_EMULADOR)("el envío de un pedido manual", () => {
  it("a un mayorista le cobra el envío que escribió el obrador", async () => {
    const { res, json } = await crear({ wholesale: true, deliveryFeeCents: 2500 });
    expect(res.status).toBe(200);
    const o = await pedidoCreado(json.orderId!);
    expect(o.deliveryFeeCents).toBe(2500);
    // Y el total lo incluye: 10 docenas mayoristas a $22 + $25 de envío.
    expect(o.totalCents).toBe(22000 + 2500);
  });

  it("un envío de cero es una decisión, no un olvido", async () => {
    // Hay mayoristas a los que no se les cobra el viaje. Cero tiene que
    // quedarse en cero y no caer de vuelta a la tarifa de la casa.
    const { json } = await crear({ wholesale: true, deliveryFeeCents: 0 });
    const o = await pedidoCreado(json.orderId!);
    expect(o.deliveryFeeCents).toBe(0);
    expect(o.totalCents).toBe(22000);
  });

  it("a un mayorista que no trae envío le pone la tarifa de la casa", async () => {
    const { json } = await crear({ wholesale: true });
    const o = await pedidoCreado(json.orderId!);
    expect(o.deliveryFeeCents).toBe(TARIFA_CASA);
  });

  it("a un pedido NORMAL le cobra la tarifa de la casa aunque le manden otra", async () => {
    // Ésta es la puerta que no se abre: el envío a mano es sólo para
    // mayoristas. Si no, el importe de un pedido cualquiera dejaría de ser una
    // decisión del negocio.
    const { json } = await crear({ wholesale: false, deliveryFeeCents: 9900 });
    const o = await pedidoCreado(json.orderId!);
    expect(o.deliveryFeeCents).toBe(TARIFA_CASA);
  });

  it("un pedido de retiro no paga envío, lo manden o no", async () => {
    const { json } = await crear({ wholesale: true, fulfillment: "pickup", address: null, deliveryFeeCents: 2500 });
    const o = await pedidoCreado(json.orderId!);
    expect(o.deliveryFeeCents).toBe(0);
  });

  it("rechaza un envío absurdo en vez de facturarlo", async () => {
    // Un "5000" tecleado de más son cincuenta mil dólares mandados de verdad.
    const { res, json } = await crear({ wholesale: true, deliveryFeeCents: 5_000_000 });
    expect(res.status).toBe(400);
    expect(json.error).toContain("envío");
  });

  it("rechaza un envío negativo", async () => {
    const { res } = await crear({ wholesale: true, deliveryFeeCents: -500 });
    expect(res.status).toBe(400);
  });

  it("rechaza un envío que no es un número", async () => {
    const { res } = await crear({ wholesale: true, deliveryFeeCents: "gratis" });
    expect(res.status).toBe(400);
  });
});

describe.skipIf(!HAY_EMULADOR)('WhatsApp AI draft confirmation', () => {
  const draftId = 'e'.repeat(64), threadId = 'f'.repeat(64);
  const body = { aiDraftId: draftId, aiReviewed: true, paid: false, fulfillment: 'pickup', date: '2026-10-28' };
  beforeEach(async () => {
    await db.doc(`businessAssistantRuns/${draftId}`).set({ kind: 'whatsapp-order', status: 'complete', uid: 'admin1', threadId, messageId: `SM${Date.now()}` });
    await db.doc(`whatsappThreads/${threadId}`).set({ name: 'QA', orderId: null });
  });
  it('concurrent confirmation and retry create exactly one unpaid order and link its thread', async () => {
    const replies = await Promise.all([crear(body), crear(body)]);
    expect(replies.map(r => r.res.status)).toEqual([200, 200]);
    expect(replies[0].json.orderId).toBe(replies[1].json.orderId);
    const id = replies[0].json.orderId!;
    expect((await pedidoCreado(id)).paymentStatus).toBe('pending');
    expect((await db.doc(`whatsappThreads/${threadId}`).get()).data()?.orderId).toBe(id);
    await db.doc(`orders/${id}`).update({ cancelledAt: 123 });
    expect((await crear(body)).json.orderId).toBe(id);
    expect((await pedidoCreado(id)).cancelledAt).toBe(123);
  });
  it('rejects unreviewed, paid, invalid-date and other-admin drafts', async () => {
    for (const patch of [{ aiReviewed: false }, { paid: true }, { date: '' }, { date: '2026-02-30' }, { fulfillment: '' }]) expect((await crear({ ...body, ...patch })).res.status).toBe(409);
    await db.doc(`businessAssistantRuns/${draftId}`).update({ uid: 'other' });
    expect((await crear(body)).res.status).toBe(409);
  });
  it('does not overwrite a linked order or another agent assignment', async () => {
    await db.doc(`whatsappThreads/${threadId}`).update({ orderId: 'existing' });
    expect((await crear(body)).res.status).toBe(409);
    await db.doc(`whatsappThreads/${threadId}`).update({ orderId: null, assignedUid: 'another' });
    expect((await crear(body)).res.status).toBe(409);
  });
});

describe.skipIf(!HAY_EMULADOR)("manual-order coupon uses trusted totals", () => {
  beforeEach(async () => {
    await db.doc("products/dl").set({
      id: "dl", nameEs: "Dulce de leche", nameEn: "Dulce de leche", emoji: "", unit: "unit",
      priceCents: 475, active: true, order: 2,
    });
    await db.doc("coupons/THANKSNOT35").set({
      type: "fixed", value: 100, active: true, createdAt: Date.now(),
      usageLimit: 0, usedCount: 0, fulfillment: "delivery",
      bundle: { priceCents: 3500, deliveryDate: "2026-11-26", classicProductId: "cf", filledProductIds: ["dl"] },
    });
  });
  const lines = [{ productId: "cf", qty: .5 }, { productId: "dl", qty: 6 }];
  async function preview(overrides: Record<string, unknown> = {}) {
    const res = await PREVIEW(new Request("http://x/api/admin/manual-order/coupon-preview", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
      body: JSON.stringify({ couponCode: "THANKSNOT35", items: lines, fulfillment: "delivery",
        date: "2026-11-26", ...overrides }),
    }));
    return { res, json: (await res.json()) as { valid?: boolean; discountCents?: number; totalCents?: number; reason?: string } };
  }
  it("previews without creating an order or incrementing uses", async () => {
    const { res, json } = await preview();
    expect(res.status).toBe(200);
    expect(json).toMatchObject({ valid: true, discountCents: 850, totalCents: 4200 });
    expect((await db.doc("coupons/THANKSNOT35").get()).data()?.usedCount).toBe(0);
  });
  it("previews and creates Thanksgiving pickup without a delivery fee", async () => {
    const previewResult = await preview({ fulfillment: "pickup" });
    expect(previewResult.res.status).toBe(200);
    expect(previewResult.json).toMatchObject({
      valid: true, discountCents: 850, deliveryFeeCents: 0, totalCents: 3500,
    });
    const { res, json } = await crear({
      items: lines, date: "2026-11-26", couponCode: "THANKSNOT35",
      fulfillment: "pickup", address: null,
    });
    expect(res.status).toBe(200);
    expect(await pedidoCreado(json.orderId!)).toMatchObject({
      couponCode: "THANKSNOT35", fulfillment: "pickup", discountCents: 850,
      deliveryFeeCents: 0, totalCents: 3500, paymentStatus: "pending",
    });
    expect((await db.doc("coupons/THANKSNOT35").get()).data()?.usedCount).toBe(1);
  });
  it("creates a single discounted manual order with one counted use", async () => {
    const { res, json } = await crear({ items: lines, date: "2026-11-26", couponCode: "THANKSNOT35" });
    expect(res.status).toBe(200);
    const order = await pedidoCreado(json.orderId!);
    expect(order).toMatchObject({ couponCode: "THANKSNOT35", discountCents: 850,
      deliveryFeeCents: 700, totalCents: 4200, paymentStatus: "pending" });
    expect((await db.doc("coupons/THANKSNOT35").get()).data()?.usedCount).toBe(1);
  });
  it("rejects wrong dates and incomplete bundles without consuming the coupon", async () => {
    expect((await crear({ items: lines, date: "2026-11-25", couponCode: "THANKSNOT35" })).res.status).toBe(400);
    expect((await crear({ items: lines.slice(0, 1), date: "2026-11-26", couponCode: "THANKSNOT35" })).res.status).toBe(400);
    expect((await db.doc("coupons/THANKSNOT35").get()).data()?.usedCount).toBe(0);
  });
  it("rejects customer-specific promos and wholesale stacking", async () => {
    expect((await crear({ items: lines, date: "2026-11-26", wholesale: true, couponCode: "THANKSNOT35" })).res.status).toBe(400);
    await db.doc("coupons/THANKSNOT35").update({ firstPurchaseOnly: true });
    expect((await crear({ items: lines, date: "2026-11-26", couponCode: "THANKSNOT35" })).res.status).toBe(400);
    expect((await db.doc("coupons/THANKSNOT35").get()).data()?.usedCount).toBe(0);
  });
});
