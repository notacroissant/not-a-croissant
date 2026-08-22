import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * La promesa que hace gcal.ts: **nada de aquí tumba un pedido**.
 *
 * Se prueba donde vive la garantía y no en las rutas. Mockear el módulo entero
 * para que explote y luego comprobar que la ruta sobrevive sería probar el
 * mock: en producción este archivo no lanza, y es justamente eso lo que hay que
 * demostrar.
 */

// Firebase, simulado: aquí no se habla con nadie.
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => ({}) }));
vi.mock("firebase-admin/app", () => ({ getApps: () => [] }));

// El armado del evento revienta. Es lo peor que puede pasar dentro.
vi.mock("../calendario", async () => {
  const real = await vi.importActual<typeof import("../calendario")>("../calendario");
  return {
    ...real,
    eventoDeEntrega: () => {
      throw new Error("algo se rompió armando el evento");
    },
  };
});

import { sincronizarEntrega, sincronizarEntregaEnSegundoPlano, calendarioActivo } from "../gcal";
import type { Order } from "../types";

const PEDIDO = { id: "abc", fulfillment: "delivery", pickupDate: "2027-03-10" } as Order;

beforeEach(() => {
  process.env.GOOGLE_CALENDAR_ID = "obrador@example.com";
});

describe("gcal, cuando algo va mal", () => {
  it("no lanza: devuelve false", async () => {
    await expect(sincronizarEntrega(PEDIDO)).resolves.toBe(false);
  });

  it("la versión en segundo plano tampoco lanza", () => {
    // Es la que llaman las rutas. Si ésta lanzara, un pedido no se crearía
    // porque el calendario falló.
    expect(() => sincronizarEntregaEnSegundoPlano(PEDIDO)).not.toThrow();
  });

  it("con el calendario apagado no intenta nada y no lanza", async () => {
    delete process.env.GOOGLE_CALENDAR_ID;
    expect(calendarioActivo()).toBe(false);
    await expect(sincronizarEntrega(PEDIDO)).resolves.toBe(false);
    expect(() => sincronizarEntregaEnSegundoPlano(PEDIDO)).not.toThrow();
  });
});
