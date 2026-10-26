import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";

vi.mock("server-only", () => ({}));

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
  return { ...real, adminDb: () => emulatorDb("pedido-manual"), verifyAdmin: async () => ({ uid: "admin1", email: "obrador@example.com" }) };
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
});

beforeEach(async () => {
  if (!HAY_EMULADOR) return;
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
