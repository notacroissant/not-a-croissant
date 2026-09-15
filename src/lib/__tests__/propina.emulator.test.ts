import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * La propina, contra la base de datos de verdad.
 *
 * Las reglas puras ya se prueban en orderPayment.test.ts. Lo que se comprueba
 * aquí es lo que sólo se ve escribiendo: que un pedido con propina siga
 * costando lo que costaba, que anotarla no lo dé por pagado, y que un importe
 * absurdo no llegue al documento.
 *
 * Para correrlo hace falta el emulador (ver orderEdit.emulator.test.ts).
 */
const HAY_EMULADOR = !!process.env.FIRESTORE_EMULATOR_HOST;

if (HAY_EMULADOR) process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-nac-propina";

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Emulator required");
    const app = getApps().find(a => a.name === "zelle-tip-test") ?? initializeApp({ projectId: "demo-nac-propina" }, "zelle-tip-test");
    return getFirestore(app);
  },
  verifyAdmin: async () => ({ uid: "admin1", email: "obrador@example.com" }),
}));

import type { Order } from "../types";

let db: FirebaseFirestore.Firestore;
let pagar: (req: Request) => Promise<Response>;

const post = (body: unknown) =>
  pagar(new Request("http://x/api/admin/orders/payment", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
    body: JSON.stringify(body),
  }));

/** Deja un pedido de $60 sin pagar y devuelve su id. */
async function pedido(over: Partial<Order> = {}): Promise<string> {
  const ref = db.collection("orders").doc();
  await ref.set({
    orderNum: "#0042", userId: "manual", customerName: "Ana", customerEmail: "ana@x.com",
    items: [], status: 0, fulfillment: "pickup", pickupDate: null, confirmedDate: null,
    address: null, customerPhone: null, totalCents: 6000, dozens: 2,
    paymentMethod: "zelle", paymentStatus: "pending", cancelledAt: null, createdAt: Date.now(),
    ...over,
  });
  return ref.id;
}

const leer = async (id: string) => (await db.doc(`orders/${id}`).get()).data() as Record<string, unknown>;

beforeAll(async () => {
  if (!HAY_EMULADOR) return;
  const { adminDb } = await import("../firebase/admin");
  db = adminDb();
  ({ POST: pagar } = await import("@/app/api/admin/orders/payment/route"));
});

describe.skipIf(!HAY_EMULADOR)("anotar una propina", () => {
  it("queda guardada y el pedido sigue costando lo mismo", async () => {
    const id = await pedido();
    expect((await post({ orderId: id, tipCents: 500 })).status).toBe(200);
    const o = await leer(id);
    expect(o.tipCents).toBe(500);
    // Lo que hace que editar o reembolsar el pedido no la borre.
    expect(o.totalCents).toBe(6000);
  });

  it("NO da el pedido por pagado", async () => {
    // La línea que no se cruza: el dinero lo sigues confirmando tú mirando la
    // cuenta de Zelle.
    const id = await pedido();
    await post({ orderId: id, tipCents: 500 });
    expect((await leer(id)).paymentStatus).toBe("pending");
  });

  it("se puede quitar", async () => {
    const id = await pedido({ tipCents: 500 } as Partial<Order>);
    expect((await post({ orderId: id, tipCents: 0 })).status).toBe(200);
    expect((await leer(id)).tipCents).toBeNull();
  });

  it("una propina más grande que el pedido no llega al documento", async () => {
    const id = await pedido();
    const res = await post({ orderId: id, tipCents: 99_999 });
    expect(res.status).toBe(400);
    expect((await leer(id)).tipCents).toBeUndefined();
  });

  it("una propina y un cambio de estado a la vez se guardan los dos", async () => {
    const id = await pedido();
    expect((await post({ orderId: id, tipCents: 250, paymentStatus: "paid" })).status).toBe(200);
    const o = await leer(id);
    expect(o.tipCents).toBe(250);
    expect(o.paymentStatus).toBe("paid");
  });

  it("un pedido cancelado no admite propina", async () => {
    const id = await pedido({ cancelledAt: Date.now() });
    expect((await post({ orderId: id, tipCents: 500 })).status).toBe(409);
    expect((await leer(id)).tipCents).toBeUndefined();
  });
});

