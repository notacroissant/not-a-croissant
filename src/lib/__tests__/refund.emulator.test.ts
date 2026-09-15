import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * Reembolsar, contra Firestore de verdad.
 *
 * Dos cosas que sólo se ven escribiendo:
 *  1. Que dos reembolsos a la vez no devuelvan más de lo cobrado. El tope se
 *     calculaba ANTES de la transacción, así que los dos veían el total entero
 *     disponible — y en un pedido de Zelle, donde Stripe no está para frenarlo,
 *     quedaba anotado (y prometido al cliente) el doble.
 *  2. Que un pedido cobrado por FACTURA no se marque «reembolsado» sin que el
 *     dinero se mueva.
 *
 * Para correrlo hace falta el emulador (ver orderEdit.emulator.test.ts).
 */
const HAY_EMULADOR = !!process.env.FIRESTORE_EMULATOR_HOST;

if (HAY_EMULADOR) process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-nac-refund";

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Emulator required");
    const app = getApps().find(a => a.name === "invoice-refund-test") ?? initializeApp({ projectId: "demo-nac-refund" }, "invoice-refund-test");
    return getFirestore(app);
  },
  verifyAdmin: async () => ({ uid: "admin1", email: "obrador@example.com" }),
}));

/** Stripe, simulado: lo que se prueba es a quién se le pide qué, no que Stripe sepa devolver. */
const REFUNDS = vi.fn(async (_a: unknown) => ({ id: "re_1" }));
const PAGOS_DE_FACTURA = vi.fn(async (_a: unknown) => ({ data: [] as unknown[] }));
vi.mock("@/lib/stripe", () => ({
  stripe: {
    refunds: { create: (a: unknown) => REFUNDS(a) },
    invoicePayments: { list: (a: unknown) => PAGOS_DE_FACTURA(a) },
    paymentIntents: { retrieve: async () => ({ id: "pi_1", status: "succeeded" }) },
  },
}));

vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async () => ({ ok: true })),
  refundEmail: () => ({ subject: "", html: "", text: "" }),
}));

import type { Order } from "../types";

let db: FirebaseFirestore.Firestore;
let POST: (req: Request) => Promise<Response>;

const ID = "pedido-reembolso";

async function sembrar(over: Partial<Order> = {}) {
  await db.doc(`orders/${ID}`).set({
    orderNum: "#0042", userId: "manual", customerName: "Ana", customerEmail: "",
    items: [], status: 0, fulfillment: "pickup", address: null, customerPhone: null,
    totalCents: 6000, dozens: 2, paymentMethod: "zelle", paymentStatus: "paid",
    stripePaymentIntentId: null, refundedCents: 0, cancelledAt: null, createdAt: Date.now(),
    ...over,
  });
}

const reembolsar = (body: Record<string, unknown> = {}) =>
  POST(new Request("http://x/api/orders/refund", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
    body: JSON.stringify({ orderId: ID, ...body }),
  }));

const pedido = async () => (await db.doc(`orders/${ID}`).get()).data() as Order;

beforeAll(async () => {
  if (!HAY_EMULADOR) return;
  const { adminDb } = await import("../firebase/admin");
  db = adminDb();
  ({ POST } = await import("@/app/api/orders/refund/route"));
});

beforeEach(async () => {
  if (!HAY_EMULADOR) return;
  REFUNDS.mockClear();
  PAGOS_DE_FACTURA.mockClear();
  PAGOS_DE_FACTURA.mockResolvedValue({ data: [] });
  await db.doc(`orders/${ID}`).delete().catch(() => {});
});

describe.skipIf(!HAY_EMULADOR)("reembolsar", () => {
  it("un reembolso total deja el pedido reembolsado por lo cobrado", async () => {
    await sembrar();
    const res = await reembolsar();
    expect(res.status).toBe(200);
    const o = await pedido();
    expect(o.refundedCents).toBe(6000);
    expect(o.paymentStatus).toBe("refunded");
  });

  it("dos reembolsos TOTALES a la vez no devuelven el doble", async () => {
    // El fallo: el tope se leía fuera de la transacción y los dos veían 6000
    // disponibles. En Zelle no hay Stripe que lo frene.
    await sembrar();
    const [a, b] = await Promise.all([reembolsar(), reembolsar()]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect((await pedido()).refundedCents).toBe(6000);
  });

  it("dos parciales a la vez suman, pero no pasan del tope", async () => {
    await sembrar();
    await Promise.all([reembolsar({ amountCents: 4000 }), reembolsar({ amountCents: 4000 })]);
    expect((await pedido()).refundedCents).toBeLessThanOrEqual(6000);
  });

  it("un parcial no marca el pedido como reembolsado del todo", async () => {
    await sembrar();
    await reembolsar({ amountCents: 1000 });
    const o = await pedido();
    expect(o.refundedCents).toBe(1000);
    expect(o.paymentStatus).toBe("paid");
  });

  it("un pedido sin pagar no se reembolsa", async () => {
    await sembrar({ paymentStatus: "pending" });
    expect((await reembolsar()).status).toBe(409);
    expect((await pedido()).refundedCents).toBe(0);
  });

  describe("cobrado por FACTURA de Stripe", () => {
    const factura = { paymentMethod: "card", stripeInvoiceId: "in_1", stripeInvoiceStatus: "paid", stripePaymentIntentId: null } as Partial<Order>;

    it("devuelve el dinero por el cargo de la factura", async () => {
      await sembrar(factura);
      PAGOS_DE_FACTURA.mockResolvedValue({ data: [{ payment: { payment_intent: "pi_factura" } }] });
      const res = await reembolsar();
      expect(res.status).toBe(200);
      expect(REFUNDS).toHaveBeenCalledWith(expect.objectContaining({ payment_intent: "pi_factura" }));
      expect((await pedido()).paymentStatus).toBe("refunded");
    });

    it("si no se puede llegar al cargo, se NIEGA en vez de mentir", async () => {
      // Antes marcaba el pedido «reembolsado» y le mandaba al cliente un correo
      // diciéndole que el dinero volvía a su tarjeta. El dinero seguía en Stripe.
      await sembrar(factura);
      PAGOS_DE_FACTURA.mockResolvedValue({ data: [] });
      const res = await reembolsar();
      expect(res.status).toBe(409);
      expect(REFUNDS).not.toHaveBeenCalled();
      const o = await pedido();
      expect(o.paymentStatus).toBe("paid");
      expect(o.refundedCents ?? 0).toBe(0);
    });
  });
});

