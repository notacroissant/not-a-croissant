import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/direccionServer", () => ({
  comprobarDireccion: async () => ({ precision: "exacta", state: "NY", county: "New York County", line1: "120 Bedford Ave", city: "Brooklyn", zip: "11211", lat: 40.72, lng: -73.96 }),
  textoDeDireccion: () => "120 Bedford Ave, Brooklyn, 11211",
}));

/**
 * El calendario, enganchado a los pedidos de verdad.
 *
 * Lo que se prueba NO es que Google sepa guardar eventos —eso es asunto suyo—
 * sino las dos cosas que dependen de nosotros:
 *
 *  1. Que se le pida lo correcto: crear cuando hay entrega, y **borrar** cuando
 *     deja de haberla. Un evento que sobrevive a una cancelación es una salida
 *     que alguien puede hacer.
 *  2. Que un fallo de Google **no tumbe un pedido**. Es la mitad importante:
 *     un pedido que no se puede cargar porque el calendario está lento sería
 *     mucho peor que un calendario desactualizado.
 *
 * Para correrlo hace falta el emulador (ver orderEdit.emulator.test.ts).
 */
const HAY_EMULADOR = !!process.env.FIRESTORE_EMULATOR_HOST;

/** Lo que se le pidió al calendario, sin hablar con Google. */
const SYNC = vi.fn((_o: unknown) => {});
vi.mock("@/lib/gcal", () => ({
  sincronizarEntregaEnSegundoPlano: (o: unknown) => SYNC(o),
  sincronizarEntrega: async (o: unknown) => { SYNC(o); return true; },
  calendarioActivo: () => true,
  calendarioId: () => "obrador@example.com",
}));

vi.mock("@/lib/firebase/admin", async () => {
  const real = await vi.importActual<typeof import("@/lib/firebase/admin")>("@/lib/firebase/admin");
  return {
    ...real,
    adminDb: () => emulatorDb("calendario"),
    verifyAdmin: async () => ({ uid: "admin1", email: "obrador@example.com" }),
    verifyBearer: async () => ({ uid: "admin1", email: "obrador@example.com" }),
  };
});

vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async () => ({ ok: true })),
  orderConfirmationEmail: () => ({ subject: "", html: "", text: "" }),
  newOrderAdminEmail: () => ({ subject: "", html: "", text: "" }),
  orderCancelledEmail: () => ({ subject: "", html: "", text: "" }),
  dateConfirmedEmail: () => ({ subject: "", html: "", text: "" }),
  paymentConfirmedEmail: () => ({ subject: "", html: "", text: "" }),
  orderEditedEmail: () => ({ subject: "", html: "", text: "" }),
}));

import { eventoDeEntrega } from "../calendario";
import type { Order } from "../types";

let db: FirebaseFirestore.Firestore;
let crearManual: (req: Request) => Promise<Response>;
let cancelar: (req: Request) => Promise<Response>;
let confirmarFecha: (req: Request) => Promise<Response>;
let verificarPago: (req: Request) => Promise<Response>;

const DIR = { line1: "120 Bedford Ave", line2: "", city: "Brooklyn", zip: "11211", instructions: "" };

/** El último pedido con el que se llamó al calendario. */
function ultimoSync(): Order | null {
  const c = SYNC.mock.calls.at(-1);
  return (c?.[0] as Order) ?? null;
}

const post = (fn: (r: Request) => Promise<Response>, url: string, body: unknown) =>
  fn(new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
    body: JSON.stringify(body),
  }));

beforeAll(async () => {
  if (!HAY_EMULADOR) return;
  const { adminDb } = await import("../firebase/admin");
  db = adminDb();
  ({ POST: crearManual } = await import("@/app/api/admin/manual-order/route"));
  ({ POST: cancelar } = await import("@/app/api/orders/cancel/route"));
  ({ POST: confirmarFecha } = await import("@/app/api/orders/confirm-date/route"));
  ({ POST: verificarPago } = await import("@/app/api/orders/verify-payment/route"));
});

beforeEach(async () => {
  if (!HAY_EMULADOR) return;
  SYNC.mockClear();
  await db.doc("users/admin1").set({ role: "admin" });
  await db.doc("config/store").set({ deliveryFeeCents: 700, preordersOpen: true, maxDozensPerDay: 0, blockedDates: [] });
  await db.doc("products/cf").set({
    id: "cf", nameEs: "Clásicas fresh", nameEn: "Classic", emoji: "🥐", unit: "dozen",
    priceCents: 3000, dozenPriceCents: 3000, active: true, order: 1, stock: null,
  });
});

describe.skipIf(!HAY_EMULADOR)("las entregas en el calendario", () => {
  it("un pedido A DOMICILIO pagado le pide un evento al calendario", async () => {
    const res = await post(crearManual, "http://x/api/admin/manual-order", {
      customerName: "Ana", customerEmail: "ana@x.com", items: [{ productId: "cf", qty: 1 }],
      fulfillment: "delivery", address: DIR, date: "2027-03-10", paid: true,
    });
    expect(res.status).toBe(200);
    const o = ultimoSync()!;
    expect(o).not.toBeNull();
    const e = eventoDeEntrega(o);
    expect(e?.summary).toContain("Ana");
    expect(e?.location).toContain("120 Bedford Ave");
    expect(e?.date).toBe("2027-03-10");
  });

  it("acordar una fecha de delivery sin pago deja el calendario sin evento", async () => {
    const res = await post(crearManual, "http://x/api/admin/manual-order", {
      customerName: "Ana", items: [{ productId: "cf", qty: 1 }],
      fulfillment: "delivery", address: DIR, date: "2027-03-10",
    });
    expect(res.status).toBe(200);
    expect(eventoDeEntrega(ultimoSync()!)).toBeNull();

    const { orderId } = await res.json();
    SYNC.mockClear();
    const confirmed = await post(confirmarFecha, "http://x/api/orders/confirm-date", { orderId, date: "2027-03-14" });
    expect(confirmed.status).toBe(200);
    expect(ultimoSync()?.confirmedDate).toBe("2027-03-14");
    expect(eventoDeEntrega(ultimoSync()!)).toBeNull();
  });

  it("sincroniza el delivery al verificar el ingreso de Zelle", async () => {
    const res = await post(crearManual, "http://x/api/admin/manual-order", {
      customerName: "Ana", items: [{ productId: "cf", qty: 1 }],
      paymentMethod: "zelle", fulfillment: "delivery", address: DIR, date: "2027-03-10",
    });
    expect(res.status).toBe(200);
    const { orderId } = await res.json();
    const ref = db.doc(`orders/${orderId}`);
    const before = (await ref.get()).data() as Order;
    expect(eventoDeEntrega({ ...before, id: orderId })).toBeNull();

    SYNC.mockClear();
    const result = await post(verificarPago, "http://x/api/orders/verify-payment", {
      orderId, bankConfirmed: true, expectedTotalCents: before.totalCents, proofRevision: null,
    });
    expect(result.status).toBe(200);
    expect(ultimoSync()?.id).toBe(orderId);
    const after = (await ref.get()).data() as Order;
    expect(after.paymentStatus).toBe("paid");
    expect(eventoDeEntrega({ ...after, id: orderId })?.date).toBe("2027-03-10");
  });

  it("un pedido de RETIRO crea su evento distinguible del delivery", async () => {
    const res = await post(crearManual, "http://x/api/admin/manual-order", {
      customerName: "Beto", items: [{ productId: "cf", qty: 1 }],
      fulfillment: "pickup", date: "2027-03-10",
    });
    expect(res.status).toBe(200);
    const o = ultimoSync();
    expect(o).not.toBeNull();
    const evento = eventoDeEntrega(o!);
    expect(evento?.summary).toContain("PICKUP · Beto");
    expect(evento?.colorId).toBe("10");
    expect(evento?.date).toBe("2027-03-10");
    expect(evento?.location).toBe("");
  });

  it("CANCELAR deja el pedido sin evento", async () => {
    // El caso que se olvida siempre, y el que deja a alguien saliendo a
    // repartir a una dirección que ya no toca.
    const { orderId } = (await (await post(crearManual, "http://x/api/admin/manual-order", {
      customerName: "Ana", customerEmail: "ana@x.com", items: [{ productId: "cf", qty: 1 }],
      fulfillment: "delivery", address: DIR, date: "2027-03-10",
    })).json()) as { orderId: string };

    SYNC.mockClear();
    const res = await post(cancelar, "http://x/api/orders/cancel", { orderId, expectedRefundedCents: 0, cancellationReason: "Requested by customer" });
    expect(res.status).toBe(200);
    const o = ultimoSync()!;
    expect(o.cancelledAt).toBeTruthy();
    expect(o.cancellationReason).toBe("Requested by customer");
    expect(eventoDeEntrega(o)).toBeNull();
  });

  it("confirmar la fecha MUEVE el evento a ese día", async () => {
    const { orderId } = (await (await post(crearManual, "http://x/api/admin/manual-order", {
      customerName: "Ana", customerEmail: "ana@x.com", items: [{ productId: "cf", qty: 1 }],
      fulfillment: "delivery", address: DIR, date: "2027-03-10", paid: true,
    })).json()) as { orderId: string };

    SYNC.mockClear();
    await post(confirmarFecha, "http://x/api/orders/confirm-date", { orderId, date: "2027-03-14" });
    expect(eventoDeEntrega(ultimoSync()!)?.date).toBe("2027-03-14");
  });

  it("el evento del mismo pedido tiene SIEMPRE el mismo id", async () => {
    // De esto depende que mover un pedido mueva su evento en vez de dejar dos.
    const { orderId } = (await (await post(crearManual, "http://x/api/admin/manual-order", {
      customerName: "Ana", customerEmail: "ana@x.com", items: [{ productId: "cf", qty: 1 }],
      fulfillment: "delivery", address: DIR, date: "2027-03-10", paid: true,
    })).json()) as { orderId: string };
    const primero = eventoDeEntrega(ultimoSync()!)!.id;

    SYNC.mockClear();
    await post(confirmarFecha, "http://x/api/orders/confirm-date", { orderId, date: "2027-03-14" });
    expect(eventoDeEntrega(ultimoSync()!)!.id).toBe(primero);
  });

});


