import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";

vi.mock("server-only", () => ({}));

/**
 * Los días cerrados y el cupo, contra un Firestore de verdad.
 *
 * Lo que se comprueba aquí es que el NO sea de verdad. Un calendario que pinta
 * un día en gris pero deja pasar el pedido no sirve de nada: la única defensa
 * que cuenta es la del servidor, porque cualquiera puede mandar una petición
 * sin pasar por la web.
 *
 * Para correrlo hace falta el emulador (ver orderEdit.emulator.test.ts).
 */
const HAY_EMULADOR = !!process.env.FIRESTORE_EMULATOR_HOST;

// Base de datos propia: esta prueba escribe config/store y pedidos de varios
// días, que otras pruebas de emulador también tocan. Ver manualOrder.emulator.
vi.mock("@/lib/firebase/admin", async () => {
  const real = await vi.importActual<typeof import("@/lib/firebase/admin")>("@/lib/firebase/admin");
  return {
    ...real,
    adminDb: () => emulatorDb("agenda"),
    verifyAdmin: async () => ({ uid: "admin1", email: "obrador@example.com" }),
    // El pedido lo hace un cliente con sesión: lo que se prueba aquí es el día,
    // no el inicio de sesión.
    verifyBearer: async () => ({ uid: "cliente1", email: "ana@example.com" }),
  };
});

// El límite de peticiones, apagado: esta prueba manda ocho pedidos seguidos con
// el mismo usuario y el límite de verdad (veinte por hora) los cortaba a mitad.
// Lo que se prueba aquí es el día, no cuántas veces se puede pedir.
vi.mock("@/lib/rateLimit", async () => {
  const real = await vi.importActual<typeof import("@/lib/rateLimit")>("@/lib/rateLimit");
  return { ...real, rateLimit: async () => ({ ok: true, retryAfterSec: 0 }) };
});

// Los correos no se mandan de verdad en una prueba.
vi.mock("@/lib/email", () => ({
  sendEmail: vi.fn(async () => ({ ok: true })),
  orderConfirmationEmail: () => ({ subject: "", html: "", text: "" }),
  newOrderAdminEmail: () => ({ subject: "", html: "", text: "" }),
}));

let db: FirebaseFirestore.Firestore;
let POST: (req: Request) => Promise<Response>;
let GET_AGENDA: (req: Request) => Promise<Response>;

/** Un día lo bastante lejos para pasar el plazo mínimo de encargo. */
const DIA = "2027-03-10";
const OTRO = "2027-03-11";

async function pedir(over: Record<string, unknown> = {}) {
  const res = await POST(
    new Request("http://x/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
      body: JSON.stringify({
        customerPhone: "2125550100",
        customerName: "Ana",
        customerEmail: "ana@example.com",
        items: [{ productId: "cf", qty: 1 }],
        fulfillment: "pickup",
        pickupDate: DIA,
        // La web sólo acepta pago en línea o Zelle: el efectivo es del mostrador.
        paymentMethod: "zelle",
        ...over,
      }),
    })
  );
  const json = (await res.json().catch(() => ({}))) as { error?: string; orderId?: string };
  return { res, json };
}

/** Siembra un pedido ya existente que ocupa cupo en un día. */
async function ocupar(id: string, fecha: string, dozens: number, campo: "pickupDate" | "confirmedDate" = "pickupDate") {
  await db.doc(`orders/${id}`).set({
    orderNum: "#" + id, userId: "u1", customerName: "Otro", customerEmail: "",
    items: [], status: 0, fulfillment: "pickup",
    pickupDate: campo === "pickupDate" ? fecha : null,
    confirmedDate: campo === "confirmedDate" ? fecha : null,
    dozens, totalCents: 1000, paymentStatus: "pending", paymentMethod: "cash",
    cancelledAt: null, createdAt: Date.now(),
  });
}

beforeAll(async () => {
  if (!HAY_EMULADOR) return;
  const { adminDb } = await import("../firebase/admin");
  db = adminDb();
  ({ POST } = await import("@/app/api/orders/route"));
  ({ GET: GET_AGENDA } = await import("@/app/api/agenda/route"));
});

beforeEach(async () => {
  if (!HAY_EMULADOR) return;
  const viejos = await db.collection("orders").get();
  await Promise.all(viejos.docs.map((d) => d.ref.delete()));
  await db.doc("config/store").set({ preordersOpen: true, maxDozensPerDay: 0, blockedDates: [] });
  await db.doc("products/cf").set({
    id: "cf", nameEs: "Clásicas fresh", nameEn: "Classic", emoji: "🥐", unit: "dozen",
    priceCents: 3000, dozenPriceCents: 3000, active: true, order: 1, stock: null,
  });
});

describe.skipIf(!HAY_EMULADOR)("días cerrados y cupo, en el servidor", () => {
  it("una imagen sin confirmar no bloquea el cupo pasado el plazo y el pedido sigue disponible para revisar", async () => {
    await db.doc("config/store").update({ maxDozensPerDay: 1 });
    await ocupar("receipt-expired", DIA, 1);
    await db.doc("orders/receipt-expired").update({
      createdAt: Date.now() - 3 * 3600_000,
      zelleProofUrl: "https://example.test/receipt.jpg",
      zelleProofWarnings: ["order-code", "date"],
    });
    expect((await pedir()).res.status).toBe(200);
    const retained = (await db.doc("orders/receipt-expired").get()).data();
    expect(retained?.zelleProofUrl).toBe("https://example.test/receipt.jpg");
    expect(retained?.cancelledAt).toBeNull();
    expect(retained?.paymentStatus).toBe("pending");
  });
  it("un día abierto deja pedir", async () => {
    const { res } = await pedir();
    expect(res.status).toBe(200);
  });

  it("un día cerrado NO deja pedir", async () => {
    // El agujero que había: la tienda entera se podía cerrar, pero un día
    // suelto no, así que la web vendía para el día que el obrador no hornea.
    await db.doc("config/store").update({ blockedDates: [DIA] });
    const { res, json } = await pedir();
    expect(res.status).toBe(409);
    expect(json.error).toMatch(/no hornea/i);
  });

  it("cerrar un día no cierra el de al lado", async () => {
    await db.doc("config/store").update({ blockedDates: [DIA] });
    const { res } = await pedir({ pickupDate: OTRO });
    expect(res.status).toBe(200);
  });

  it("un día lleno NO deja pedir", async () => {
    await db.doc("config/store").update({ maxDozensPerDay: 10 });
    await ocupar("a", DIA, 10);
    const { res, json } = await pedir();
    expect(res.status).toBe(409);
    expect(json.error).toMatch(/completo/i);
  });

  it("cuenta también los pedidos MOVIDOS a ese día", async () => {
    // El fallo silencioso de antes: la cuenta miraba sólo `pickupDate`, así que
    // un pedido movido a este día con `confirmedDate` no pesaba y el día se
    // sobrevendía justo cuando más lleno estaba.
    await db.doc("config/store").update({ maxDozensPerDay: 10 });
    await ocupar("a", DIA, 10, "confirmedDate");
    const { res } = await pedir();
    expect(res.status).toBe(409);
  });

  it("un pedido cancelado no ocupa cupo", async () => {
    await db.doc("config/store").update({ maxDozensPerDay: 10 });
    await ocupar("a", DIA, 10);
    await db.doc("orders/a").update({ cancelledAt: Date.now() });
    const { res } = await pedir();
    expect(res.status).toBe(200);
  });

  it("no cuenta dos veces el pedido que tiene las dos fechas iguales", async () => {
    // Sin juntar por id, ese pedido pesaría el doble y el día parecería lleno
    // teniendo la mitad libre.
    await db.doc("config/store").update({ maxDozensPerDay: 10 });
    await ocupar("a", DIA, 6);
    await db.doc("orders/a").update({ confirmedDate: DIA });
    const { res } = await pedir(); // 6 + 1 = 7, cabe
    expect(res.status).toBe(200);
  });

  it("sin tope, un día aguanta lo que sea", async () => {
    await ocupar("a", DIA, 500);
    const { res } = await pedir();
    expect(res.status).toBe(200);
  });
});

describe.skipIf(!HAY_EMULADOR)("la agenda pública", () => {
  const leer = async () => {
    const res = await GET_AGENDA(new Request(`http://x/api/agenda?desde=${DIA}`));
    return (await res.json()) as { dias: { fecha: string; estado: string; quedan: number | null }[] };
  };

  it("marca los días cerrados y los llenos", async () => {
    await db.doc("config/store").update({ blockedDates: [DIA], maxDozensPerDay: 10 });
    await ocupar("a", OTRO, 10);
    const { dias } = await leer();
    expect(dias.find((d) => d.fecha === DIA)?.estado).toBe("cerrado");
    expect(dias.find((d) => d.fecha === OTRO)?.estado).toBe("lleno");
  });

  it("dice cuánto queda libre", async () => {
    await db.doc("config/store").update({ maxDozensPerDay: 10 });
    await ocupar("a", DIA, 4);
    const { dias } = await leer();
    expect(dias.find((d) => d.fecha === DIA)?.quedan).toBe(6);
  });

  it("sin tope, «quedan» es null y no cero", async () => {
    // Un cero cerraría la tienda entera en el calendario del cliente.
    const { dias } = await leer();
    expect(dias.find((d) => d.fecha === DIA)?.quedan).toBeNull();
  });

  it("NO deja escapar ni un dato de ningún pedido", async () => {
    await ocupar("a", DIA, 4);
    await db.doc("orders/a").update({ customerName: "Secreto", customerEmail: "secreto@x.com", totalCents: 12345 });
    const res = await GET_AGENDA(new Request(`http://x/api/agenda?desde=${DIA}`));
    const crudo = await res.text();
    expect(crudo).not.toContain("Secreto");
    expect(crudo).not.toContain("secreto@x.com");
    expect(crudo).not.toContain("12345");
  });

  it("una fecha de entrada inventada no la rompe", async () => {
    const res = await GET_AGENDA(new Request("http://x/api/agenda?desde=hola"));
    expect(res.status).toBe(200);
    expect((await res.json()).dias.length).toBeGreaterThan(0);
  });
});
