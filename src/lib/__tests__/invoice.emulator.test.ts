import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * Facturar por Stripe, contra un Firestore de verdad y un Stripe de mentira.
 *
 * Stripe va simulado a propósito: lo que hay que comprobar no es que Stripe
 * sepa mandar facturas —eso es asunto suyo—, sino QUÉ le pedimos. Y sobre todo
 * lo que el obrador pidió expresamente: que use **el mismo cliente** que ya
 * tiene en su cuenta y no cree uno nuevo en cada pedido, que partiría en
 * pedazos el historial del negocio justo donde él lo consulta.
 *
 * Para correrlo hace falta el emulador (ver orderEdit.emulator.test.ts).
 */
const HAY_EMULADOR = !!process.env.FIRESTORE_EMULATOR_HOST;

/** Los parámetros van tipados para poder mirar CON QUÉ se llamó a Stripe. */
type Params = Record<string, unknown>;

const S = {
  customersRetrieve: vi.fn(async (id: string) => ({ id, deleted: false })),
  customersList: vi.fn(async (_p: Params) => ({ data: [] as { id: string }[] })),
  customersCreate: vi.fn(async (_p: Params) => ({ id: "cus_nuevo" })),
  invoicesCreate: vi.fn(async (_p: Params) => ({ id: "in_1", status: "draft" })),
  invoicesDelete: vi.fn(async (_id: string) => ({ deleted: true })),
  invoiceItemsCreate: vi.fn(async (_p: Params) => ({ id: "ii_1" })),
  finalize: vi.fn(async (id: string) => ({ id, status: "open" })),
  send: vi.fn(async (id: string) => ({
    id,
    status: "open",
    number: "NAC-0001",
    hosted_invoice_url: "https://invoice.stripe.com/x",
  })),
};
vi.mock("@/lib/stripe", () => ({
  stripe: {
    customers: { retrieve: S.customersRetrieve, list: S.customersList, create: S.customersCreate },
    invoices: { create: S.invoicesCreate, del: S.invoicesDelete, finalizeInvoice: S.finalize, sendInvoice: S.send },
    invoiceItems: { create: S.invoiceItemsCreate },
  },
}));

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Emulator required");
    const app = getApps().find(a => a.name === "invoice-create-test") ?? initializeApp({ projectId: "demo-nac-invoice-create" }, "invoice-create-test");
    return getFirestore(app);
  },
  verifyAdmin: async () => ({ uid: "admin1", email: "obrador@example.com" }),
}));

import type { Order, OrderItem } from "../types";

let db: FirebaseFirestore.Firestore;
let POST: (req: Request) => Promise<Response>;

const ORDER_ID = "order-invoice-emu";
const ITEM: OrderItem = {
  productId: "cf", name: "Clásicas fresh", emoji: "🥐", unit: "dozen",
  qty: 10, unitPriceCents: 2200, lineTotalCents: 22000,
};

async function sembrar(over: Partial<Order> = {}) {
  await db.doc(`orders/${ORDER_ID}`).set({
    orderNum: "#0042", userId: "manual", customerName: "Café Buenos Aires",
    customerEmail: "cafe@example.com", items: [ITEM], status: 0, fulfillment: "pickup",
    pickupDate: null, confirmedDate: null, dateConfirmedAt: null, address: null,
    customerPhone: null, deliveryFeeCents: 0, totalCents: 22000, dozens: 10,
    paymentMethod: "card", paymentStatus: "pending", stripePaymentIntentId: null,
    zelleProofUrl: null, zelleMarkedSentAt: null, adminNote: null, cancelledAt: null,
    notes: null, createdAt: Date.now(), wholesale: true, ...over,
  });
}

const facturar = (expectedDueDate?: string) =>
  POST(
    new Request("http://x/api/admin/orders/invoice", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
      body: JSON.stringify({ orderId: ORDER_ID, expectedDueDate }),
    })
  );

const pedido = async () => (await db.doc(`orders/${ORDER_ID}`).get()).data() as Order;

beforeAll(async () => {
  if (!HAY_EMULADOR) return;
  const { adminDb } = await import("../firebase/admin");
  db = adminDb();
  ({ POST } = await import("@/app/api/admin/orders/invoice/route"));
});

beforeEach(async () => {
  if (!HAY_EMULADOR) return;
  for (const f of Object.values(S)) f.mockClear();
  S.customersList.mockResolvedValue({ data: [] });
  await db.doc(`orders/${ORDER_ID}`).delete().catch(() => {});
  await db.doc("config/store").delete().catch(() => {});
});

describe.skipIf(!HAY_EMULADOR)("facturar un pedido por Stripe", () => {
  it("uses the agreed date only after a matching confirmation and rejects expired dates", async () => {
    await sembrar({ paymentDueDate: "2020-10-15" });
    expect((await facturar("2020-10-15")).status).toBe(409);
    await sembrar({ paymentDueDate: "2040-01-03" });
    expect((await facturar()).status).toBe(409);
    expect(S.invoicesCreate).not.toHaveBeenCalled();
    expect((await facturar("2040-01-03")).status).toBe(200);
    const params = S.invoicesCreate.mock.calls[0][0];
    expect(params.due_date).toBe(Date.parse("2040-01-04T04:59:59Z") / 1000);
    expect(params.days_until_due).toBeUndefined();
    expect((await pedido()).stripeInvoiceDueDate).toBe("2040-01-03");
  });
  it("keeps a payment webhook that arrives while the send response is in flight", async () => {
    await sembrar();
    S.send.mockImplementationOnce(async (id: string) => {
      const before = await pedido();
      expect(before.stripeInvoiceId).toBe(id);
      await db.doc(`orders/${ORDER_ID}`).update({ stripeInvoiceStatus: "paid", paymentStatus: "paid" });
      return { id, status: "open", number: "NAC-0001", hosted_invoice_url: "https://invoice.stripe.com/x" };
    });
    expect((await facturar()).status).toBe(200);
    expect(await pedido()).toMatchObject({ paymentStatus: "paid", stripeInvoiceStatus: "paid" });
  });

  it("reutiliza el cliente que YA existe en Stripe con ese email", async () => {
    S.customersList.mockResolvedValue({ data: [{ id: "cus_elDeSiempre" }] });
    await sembrar();
    const res = await facturar();
    expect(res.status).toBe(200);
    expect(S.customersList).toHaveBeenCalledWith({ email: "cafe@example.com", limit: 1 });
    expect(S.customersCreate).not.toHaveBeenCalled();
    expect(S.invoicesCreate.mock.calls[0]?.[0]).toMatchObject({ customer: "cus_elDeSiempre" });
    expect((await pedido()).stripeCustomerId).toBe("cus_elDeSiempre");
  });

  it("sólo crea uno nuevo cuando de verdad no existe ninguno", async () => {
    await sembrar();
    await facturar();
    expect(S.customersCreate).toHaveBeenCalledWith(
      expect.objectContaining({ email: "cafe@example.com", name: "Café Buenos Aires" })
    );
    expect((await pedido()).stripeCustomerId).toBe("cus_nuevo");
  });

  it("el cliente ya anotado en el pedido gana: no se vuelve a buscar", async () => {
    await sembrar({ stripeCustomerId: "cus_anotado" });
    await facturar();
    expect(S.customersRetrieve).toHaveBeenCalledWith("cus_anotado");
    expect(S.customersList).not.toHaveBeenCalled();
    expect(S.invoicesCreate.mock.calls[0]?.[0]).toMatchObject({ customer: "cus_anotado" });
  });

  it("si ese cliente ya no existe en Stripe, busca de nuevo en vez de fallar", async () => {
    S.customersRetrieve.mockRejectedValueOnce(new Error("No such customer"));
    S.customersList.mockResolvedValue({ data: [{ id: "cus_otro" }] });
    await sembrar({ stripeCustomerId: "cus_borrado" });
    const res = await facturar();
    expect(res.status).toBe(200);
    expect(S.invoicesCreate.mock.calls[0]?.[0]).toMatchObject({ customer: "cus_otro" });
  });

  it("la factura lleva el pedido dentro, para que el webhook sepa a quién marcar", async () => {
    await sembrar();
    await facturar();
    expect(S.invoicesCreate.mock.calls[0]?.[0]).toMatchObject({
      collection_method: "send_invoice",
      metadata: { orderId: ORDER_ID, orderNum: "#0042" },
    });
  });

  // Sin esto, Stripe barre a esta factura cualquier ítem suelto que el cliente
  // tenga pendiente y el café paga algo que no pidió en este pedido.
  it("no arrastra ítems sueltos que el cliente tuviera pendientes", async () => {
    await sembrar();
    await facturar();
    expect(S.invoicesCreate.mock.calls[0]?.[0]).toMatchObject({ pending_invoice_items_behavior: "exclude" });
  });

  it("una línea por concepto, y todas contra ESTA factura", async () => {
    await sembrar({ deliveryFeeCents: 1000, totalCents: 23000, fulfillment: "delivery" });
    await facturar();
    const descripciones = S.invoiceItemsCreate.mock.calls.map((c) => c[0]?.description);
    expect(descripciones).toEqual(["10 × Clásicas fresh", "Envío a domicilio"]);
    for (const c of S.invoiceItemsCreate.mock.calls) expect(c[0]?.invoice).toBe("in_1");
  });

  it("la finaliza y le pide a Stripe que la mande", async () => {
    await sembrar();
    await facturar();
    expect(S.finalize).toHaveBeenCalledWith("in_1", { auto_advance: true });
    expect(S.send).toHaveBeenCalledWith("in_1");
    const o = await pedido();
    expect(o.stripeInvoiceId).toBe("in_1");
    expect(o.stripeInvoiceUrl).toBe("https://invoice.stripe.com/x");
    expect(o.stripeInvoiceStatus).toBe("open");
    expect(typeof o.stripeInvoiceSentAt).toBe("number");
  });

  it("el plazo sale de los ajustes del negocio", async () => {
    await db.doc("config/store").set({ invoiceDaysUntilDue: 30 });
    await sembrar();
    await facturar();
    expect(S.invoicesCreate.mock.calls[0]?.[0]).toMatchObject({ days_until_due: 30 });
  });

  // Un segundo toque del botón no es una segunda factura.
  it("no manda dos facturas por el mismo pedido", async () => {
    await sembrar({ stripeInvoiceId: "in_1", stripeInvoiceStatus: "open", stripeInvoiceUrl: "https://invoice.stripe.com/x" });
    const res = await facturar();
    expect(res.status).toBe(200);
    expect((await res.json()).already).toBe(true);
    expect(S.invoicesCreate).not.toHaveBeenCalled();
  });

  it("no se le pide dinero a quien ya pagó", async () => {
    await sembrar({ paymentStatus: "paid" });
    const res = await facturar();
    expect(res.status).toBe(409);
    expect(S.invoicesCreate).not.toHaveBeenCalled();
  });

  // La factura es cosa de mayoristas: un cliente de mostrador paga en el
  // momento. El servidor lo rechaza aunque alguien llame a la ruta a mano.
  it("un pedido que no es mayorista no se factura", async () => {
    await sembrar({ wholesale: false });
    const res = await facturar();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/mayorista/i);
    expect(S.invoicesCreate).not.toHaveBeenCalled();
  });

  it("sin email no se manda nada", async () => {
    await sembrar({ customerEmail: "" });
    const res = await facturar();
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/email/i);
    expect(S.invoicesCreate).not.toHaveBeenCalled();
  });

  // Lo que nunca debe pasar: mandarle al cliente un importe que no acordó.
  it("si las líneas no suman el total, no se manda NADA", async () => {
    await sembrar({ totalCents: 99999 }); // el total no cuadra con las líneas
    const res = await facturar();
    expect(res.status).toBe(500);
    expect(S.invoicesCreate).not.toHaveBeenCalled();
    expect((await pedido()).stripeInvoiceId).toBeUndefined();
  });

  it("le manda a Stripe la fecha de entrega en el pie", async () => {
    // Es lo que pidió el obrador: un mayorista que recibe una factura a quince
    // días tiene que saber qué entrega está pagando.
    await sembrar({
      fulfillment: "delivery",
      confirmedDate: "2026-08-22",
      address: { line1: "120 Bedford Ave", line2: null, city: "Brooklyn", zip: "11211", instructions: null, lat: null, lng: null },
      deliveryFeeCents: 1500,
      totalCents: 23500,
    });
    const res = await facturar();
    expect(res.status).toBe(200);
    const pie = String((S.invoicesCreate.mock.calls[0]?.[0] as Params).footer ?? "");
    expect(pie).toContain("22 de agosto");
    expect(pie).toContain("120 Bedford Ave");
  });

  it("si todavía no hay fecha, el pie lo dice en vez de quedarse vacío", async () => {
    await sembrar({ fulfillment: "delivery", pickupDate: null, confirmedDate: null });
    await facturar();
    const pie = String((S.invoicesCreate.mock.calls[0]?.[0] as Params).footer ?? "");
    expect(pie).toContain("a coordinar");
  });

  it("si falla el envío, conserva la referencia sin afirmar que se envió o pagó", async () => {
    S.send.mockRejectedValueOnce(new Error("send_failed"));
    await sembrar();
    const res = await facturar();
    expect(res.status).toBe(502);
    const o = await pedido();
    expect(o).toMatchObject({ stripeInvoiceId: "in_1", stripeInvoiceStatus: "draft", paymentStatus: "pending" });
    expect(o.stripeInvoiceSentAt).toBeUndefined();
    // The prepared invoice exists in Stripe; losing its ID would create a duplicate on retry.
    expect((await facturar()).status).toBe(409);
    expect(S.invoicesCreate).toHaveBeenCalledOnce();
  });

  it("deletes an inert draft if the order is cancelled while Stripe prepares it", async () => {
    await sembrar();
    S.invoiceItemsCreate.mockImplementationOnce(async () => {
      const { cancelOrderAndRestoreStock } = await import("../stock");
      expect((await cancelOrderAndRestoreStock(ORDER_ID, { canCancel: () => true })).state).toBe("cancelled");
      return { id: "ii_1" };
    });
    expect((await facturar()).status).toBe(409);
    expect(S.invoicesCreate).toHaveBeenCalledWith(expect.objectContaining({ auto_advance: false }));
    expect(S.invoicesDelete).toHaveBeenCalledWith("in_1");
    expect(S.finalize).not.toHaveBeenCalled();
    expect(S.send).not.toHaveBeenCalled();
    expect((await pedido()).stripeInvoiceId).toBeUndefined();
  });

  it("does not send a stale amount if the order changes before the draft claim", async () => {
    await sembrar();
    S.invoiceItemsCreate.mockImplementationOnce(async () => {
      await db.doc(`orders/${ORDER_ID}`).update({ totalCents: 23000 });
      return { id: "ii_1" };
    });
    expect((await facturar()).status).toBe(409);
    expect(S.invoicesDelete).toHaveBeenCalledWith("in_1");
    expect(S.send).not.toHaveBeenCalled();
  });

  it("blocks cancellation once the draft is claimed and before it is sent", async () => {
    await sembrar();
    S.finalize.mockImplementationOnce(async id => {
      const { POST: cancel } = await import("@/app/api/orders/cancel/route");
      const response = await cancel(new Request("http://test/api/orders/cancel", { method: "POST", body: JSON.stringify({ orderId: ORDER_ID, expectedRefundedCents: 0, cancellationReason: "Requested by customer" }) }));
      expect(response.status).toBe(409);
      expect((await pedido()).cancelledAt).toBeNull();
      return { id, status: "open" };
    });
    expect((await facturar()).status).toBe(200);
    expect(S.send).toHaveBeenCalledTimes(1);
  });

  it("sends only the winning draft for concurrent invoice requests", async () => {
    await sembrar();
    let created = 0;
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    S.invoicesCreate.mockImplementation(async () => {
      const id = `in_concurrent_${++created}`;
      if (created === 2) release();
      await barrier;
      return { id, status: "draft" };
    });
    try {
      const responses = await Promise.all([facturar(), facturar()]);
      expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
      expect(S.send).toHaveBeenCalledTimes(1);
      expect(S.send).toHaveBeenCalledWith((await pedido()).stripeInvoiceId);
      expect(S.invoicesDelete).toHaveBeenCalledTimes(1);
      expect(S.invoicesDelete.mock.calls[0][0]).not.toBe((await pedido()).stripeInvoiceId);
    } finally { S.invoicesCreate.mockImplementation(async () => ({ id: "in_1", status: "draft" })); }
  }, 60000);
});

