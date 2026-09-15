import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * Adjuntar el comprobante de un Zelle desde el panel, contra Firestore de verdad.
 *
 * Lo que importa aquí es que sólo entre lo que es un comprobante. El campo se
 * enseña como prueba de un cobro: si aceptara un enlace cualquiera, el día que
 * haga falta enseñarlo podría llevar a una imagen que ya no existe, o a otra
 * distinta de la que se guardó.
 *
 * Para correrlo hace falta el emulador (ver orderEdit.emulator.test.ts).
 */
const HAY_EMULADOR = !!process.env.FIRESTORE_EMULATOR_HOST;

// Base de datos propia: ver manualOrder.emulator.test.ts.
if (HAY_EMULADOR) process.env.FIREBASE_ADMIN_PROJECT_ID = "demo-nac-comprobante";

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Emulator required");
    const app = getApps().find(a => a.name === "zelle-proof-test") ?? initializeApp({ projectId: "demo-nac-comprobante" }, "zelle-proof-test");
    return getFirestore(app);
  },
  verifyAdmin: async () => ({ uid: "admin1", email: "obrador@example.com" }),
}));

/**
 * Vision, simulado. Lo que se prueba no es que Google sepa leer —eso es asunto
 * suyo— sino qué hacemos con lo que devuelve, y sobre todo qué NO hacemos
 * cuando no devuelve nada.
 */
const OCR = vi.fn(async (_url: string): Promise<string | null> => null);
vi.mock("@/lib/vision", () => ({
  textoDeImagen: (url: string) => OCR(url),
  lecturaActiva: () => true,
}));

import type { Order } from "../types";

let db: FirebaseFirestore.Firestore;
let POST: (req: Request) => Promise<Response>;

const ORDER_ID = "pedido-comprobante";
const BUENA = "https://firebasestorage.googleapis.com/v0/b/nac.appspot.com/o/zelle-proofs%2Fadmin1%2Fpedido-comprobante%2Fcomprobante.jpg?alt=media&token=abc";

async function sembrar(over: Partial<Order> = {}) {
  await db.doc(`orders/${ORDER_ID}`).set({
    orderNum: "#0042", userId: "manual", customerName: "Ana", customerEmail: "",
    items: [], status: 0, fulfillment: "pickup", address: null, customerPhone: null,
    totalCents: 3000, dozens: 1, paymentMethod: "zelle", paymentStatus: "pending",
    zelleProofUrl: null, zelleMarkedSentAt: null, cancelledAt: null, createdAt: Date.now(),
    ...over,
  });
}

const adjuntar = (body: Record<string, unknown>) =>
  POST(
    new Request("http://x/api/admin/orders/zelle-proof", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
      body: JSON.stringify({ orderId: ORDER_ID, ...body }),
    })
  );

const pedido = async () => (await db.doc(`orders/${ORDER_ID}`).get()).data() as Order;

beforeAll(async () => {
  if (!HAY_EMULADOR) return;
  const { adminDb } = await import("../firebase/admin");
  db = adminDb();
  ({ POST } = await import("@/app/api/admin/orders/zelle-proof/route"));
});

beforeEach(async () => {
  if (!HAY_EMULADOR) return;
  OCR.mockReset();
  OCR.mockResolvedValue(null);
  await db.doc(`orders/${ORDER_ID}`).delete().catch(() => {});
});

describe.skipIf(!HAY_EMULADOR)("adjuntar el comprobante de un Zelle", () => {
  it("lo guarda en el pedido, con la marca de cuándo", async () => {
    await sembrar();
    const res = await adjuntar({ url: BUENA });
    expect(res.status).toBe(200);
    const o = await pedido();
    expect(o.zelleProofUrl).toBe(BUENA);
    expect(typeof o.zelleMarkedSentAt).toBe("number");
  });

  it("funciona en un pedido MANUAL, que es para lo que se hizo", async () => {
    // La ruta del cliente exige que el pedido sea suyo, y un pedido cargado a
    // mano no es de nadie: ahí es donde no había forma de guardar la captura.
    await sembrar({ userId: "manual", source: "manual" });
    expect((await adjuntar({ url: BUENA })).status).toBe(200);
  });

  it("se puede cambiar por otro", async () => {
    await sembrar({ zelleProofUrl: BUENA });
    const otra = BUENA.replace("comprobante.jpg", "comprobante.png");
    await adjuntar({ url: otra });
    expect((await pedido()).zelleProofUrl).toBe(otra);
  });

  it("se puede quitar, y se borra también la marca de mandado", async () => {
    // Adjuntar la captura equivocada y no poder deshacerlo deja el pedido
    // diciendo que te pagó otra persona. Y un "mandado" sin nada que lo
    // respalde es peor que nada.
    await sembrar({ zelleProofUrl: BUENA, zelleMarkedSentAt: 123 });
    const res = await adjuntar({ url: null });
    expect(res.status).toBe(200);
    const o = await pedido();
    expect(o.zelleProofUrl).toBeNull();
    expect(o.zelleMarkedSentAt).toBeNull();
  });

  it("rechaza un enlace que no es de nuestro Storage", async () => {
    await sembrar();
    const res = await adjuntar({ url: "https://ejemplo.com/comprobante.jpg" });
    expect(res.status).toBe(400);
    expect((await pedido()).zelleProofUrl).toBeNull();
  });

  it("rechaza un host que sólo se PARECE al nuestro", async () => {
    // "firebasestorage.googleapis.com.malo.com" contiene el nombre bueno.
    await sembrar();
    const res = await adjuntar({ url: "https://firebasestorage.googleapis.com.malo.com/x.jpg" });
    expect(res.status).toBe(400);
  });

  it("rechaza algo que ni siquiera es un enlace", async () => {
    await sembrar();
    expect((await adjuntar({ url: "comprobante.jpg" })).status).toBe(400);
    expect((await adjuntar({ url: 42 })).status).toBe(400);
  });

  it("rechaza un javascript: disfrazado", async () => {
    await sembrar();
    expect((await adjuntar({ url: "javascript:alert(1)" })).status).toBe(400);
  });

  it("no toca un pedido que no es de Zelle", async () => {
    // El comprobante de un Zelle en un pedido pagado con tarjeta no prueba nada.
    await sembrar({ paymentMethod: "card" });
    const res = await adjuntar({ url: BUENA });
    expect(res.status).toBe(400);
    expect((await pedido()).zelleProofUrl).toBeNull();
  });

  it("un pedido que no existe da 404 y no crea nada", async () => {
    const res = await POST(
      new Request("http://x/api/admin/orders/zelle-proof", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
        body: JSON.stringify({ orderId: "no-existe", url: BUENA.replace(ORDER_ID, "no-existe") }),
      })
    );
    expect(res.status).toBe(404);
    expect((await db.doc("orders/no-existe").get()).exists).toBe(false);
  });

  it("sin orderId no hace nada", async () => {
    const res = await POST(
      new Request("http://x/api/admin/orders/zelle-proof", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
        body: JSON.stringify({ url: BUENA }),
      })
    );
    expect(res.status).toBe(400);
  });

  it("queda en el registro, marcado, porque es la prueba de un cobro", async () => {
    await sembrar();
    await adjuntar({ url: BUENA });
    const log = await db.collection("auditLog").where("action", "==", "order.zelle-proof").get();
    expect(log.size).toBeGreaterThan(0);
    expect(log.docs[0].data().flagged).toBe(true);
  });

  describe("lo que dice la captura", () => {
    it("guarda el monto leído y que coincide", async () => {
      OCR.mockResolvedValue("Zelle\nYou sent $30.00\nto Ana");
      await sembrar({ totalCents: 3000 });
      await adjuntar({ url: BUENA });
      const o = await pedido();
      expect(o.zelleProofCheck).toBe("coincide");
      expect(o.zelleProofAmountCents).toBe(3000);
    });

    it("avisa cuando el comprobante dice otra cosa", async () => {
      OCR.mockResolvedValue("You sent $45.00");
      await sembrar({ totalCents: 6000 });
      await adjuntar({ url: BUENA });
      const o = await pedido();
      expect(o.zelleProofCheck).toBe("no-coincide");
      expect(o.zelleProofAmountCents).toBe(4500);
    });

    it("NO marca el pedido como pagado, ni cuando coincide", async () => {
      // Es la regla que gobierna todo esto: avisa, no decide. Una captura se
      // edita en treinta segundos.
      OCR.mockResolvedValue("You sent $30.00");
      await sembrar({ totalCents: 3000 });
      await adjuntar({ url: BUENA });
      expect((await pedido()).paymentStatus).toBe("pending");
    });

    it("una captura ilegible se anota como tal, sin monto inventado", async () => {
      OCR.mockResolvedValue("una foto de un croissant");
      await sembrar({ totalCents: 3000 });
      await adjuntar({ url: BUENA });
      const o = await pedido();
      expect(o.zelleProofCheck).toBe("ilegible");
      expect(o.zelleProofAmountCents).toBeNull();
    });

    it("si Google no contesta, el comprobante SE GUARDA igual", async () => {
      // Lo importante de todo el archivo: una ayuda que se cae no puede
      // impedir que se guarde la prueba de un cobro.
      OCR.mockResolvedValue(null);
      await sembrar({ totalCents: 3000 });
      const res = await adjuntar({ url: BUENA });
      expect(res.status).toBe(200);
      const o = await pedido();
      expect(o.zelleProofUrl).toBe(BUENA);
      expect(o.zelleProofCheck).toBe("sin-revisar");
    });

    it("si Vision explota, tampoco se cae el comprobante", async () => {
      OCR.mockRejectedValue(new Error("403 API disabled"));
      await sembrar({ totalCents: 3000 });
      const res = await adjuntar({ url: BUENA }).catch(() => null);
      expect(res?.status).toBe(200);
      expect((await pedido()).zelleProofUrl).toBe(BUENA);
    });

    it("un comprobante nuevo BORRA el veredicto del anterior", async () => {
      // Si no, durante unos segundos enseñaría el "coincide" del viejo — y ése
      // es justo el momento en que alguien mira y marca pagado.
      await sembrar({ totalCents: 3000, zelleProofUrl: BUENA, zelleProofCheck: "coincide", zelleProofAmountCents: 3000 });
      OCR.mockResolvedValue(null);
      await adjuntar({ url: BUENA.replace("comprobante.jpg", "comprobante.png") });
      const o = await pedido();
      expect(o.zelleProofCheck).toBe("sin-revisar");
      expect(o.zelleProofAmountCents).toBeNull();
    });

    it("al quitar el comprobante se va también su veredicto", async () => {
      await sembrar({ zelleProofUrl: BUENA, zelleProofCheck: "coincide", zelleProofAmountCents: 3000 });
      await adjuntar({ url: null });
      const o = await pedido();
      expect(o.zelleProofCheck).toBeNull();
      expect(o.zelleProofAmountCents).toBeNull();
    });

    it("no se lee nada al quitar: no hay imagen que leer", async () => {
      await sembrar({ zelleProofUrl: BUENA });
      await adjuntar({ url: null });
      expect(OCR).not.toHaveBeenCalled();
    });
  });
});

describe.skipIf(!HAY_EMULADOR)("volver a revisar el comprobante que ya está", () => {
  // La lectura corre UNA vez, al adjuntar. Un comprobante guardado mientras
  // Cloud Vision estaba sin activar se quedaba sin leer para siempre, y la
  // única forma de pedirlo era volver a subir la misma imagen.
  const revisar = (id = ORDER_ID) =>
    POST(new Request("http://x/api/admin/orders/zelle-proof", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer t" },
      body: JSON.stringify({ orderId: id, revisar: true }),
    }));

  it("lee el que ya estaba guardado sin leer", async () => {
    await sembrar({ zelleProofUrl: BUENA, zelleProofCheck: "sin-revisar", totalCents: 3000 } as Partial<Order>);
    OCR.mockResolvedValue("Zelle\nYou sent $30.00");
    expect((await revisar()).status).toBe(200);
    const o = await pedido();
    expect(o.zelleProofCheck).toBe("coincide");
    expect(o.zelleProofAmountCents).toBe(3000);
  });

  it("no toca el comprobante ni el pago", async () => {
    await sembrar({ zelleProofUrl: BUENA, zelleMarkedSentAt: 123, totalCents: 3000 } as Partial<Order>);
    OCR.mockResolvedValue("You sent $30.00");
    await revisar();
    const o = await pedido();
    expect(o.zelleProofUrl).toBe(BUENA);
    expect(o.zelleMarkedSentAt).toBe(123);
    expect(o.paymentStatus).toBe("pending");
  });

  it("si Google no contesta, NO borra lo que ya se había leído", async () => {
    // Cambiar un dato bueno por nada es peor que quedarse como estaba.
    await sembrar({ zelleProofUrl: BUENA, zelleProofCheck: "coincide", zelleProofAmountCents: 3000, totalCents: 3000 } as Partial<Order>);
    OCR.mockResolvedValue(null);
    const res = await revisar();
    expect(res.status).toBe(200);
    const cuerpo = (await res.json()) as { estado: string; error?: string };
    expect(cuerpo.estado).toBe("sin-revisar");
    expect(cuerpo.error).toContain("Cloud Vision");
    const o = await pedido();
    expect(o.zelleProofCheck).toBe("coincide");
    expect(o.zelleProofAmountCents).toBe(3000);
  });

  it("un pedido sin comprobante no tiene nada que revisar", async () => {
    await sembrar();
    expect((await revisar()).status).toBe(400);
  });

  it("un pedido que no existe da 404", async () => {
    expect((await revisar("no-existe")).status).toBe(404);
  });

  it("queda en el registro, pero SIN marcar: no se declaró ningún dinero", async () => {
    await sembrar({ zelleProofUrl: BUENA, totalCents: 3000 } as Partial<Order>);
    OCR.mockResolvedValue("You sent $30.00");
    await revisar();
    const log = await db.collection("auditLog").where("action", "==", "order.zelle-proof.revisar").get();
    expect(log.size).toBeGreaterThan(0);
    expect(log.docs[0].data().flagged).toBe(false);
  });
});

describe.skipIf(!HAY_EMULADOR)("cuando pagan de MÁS", () => {
  it("guarda el monto leído, que es de lo que sale la propina", async () => {
    // El fallo: el monto se guardaba sólo si el veredicto era "coincide" o
    // "no-coincide". Al aparecer "de-mas" ese caso se quedó fuera, así que
    // quien pagaba de más quedaba como si no se hubiera leído nada — y el
    // botón de anotar la propina no salía nunca.
    OCR.mockResolvedValue("Zelle\nYou sent $65.00\nto Ana");
    await sembrar({ totalCents: 6000 });
    await adjuntar({ url: BUENA });
    const o = await pedido();
    expect(o.zelleProofCheck).toBe("de-mas");
    expect(o.zelleProofAmountCents).toBe(6500);
  });
});

