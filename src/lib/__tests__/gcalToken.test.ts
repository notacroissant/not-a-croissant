import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/**
 * El camino de fallo al pedir el token de Calendar.
 *
 * Existe por el fallo que tuvo esto durante semanas: el token se pedía a
 * firebase-admin, que NUNCA incluye el permiso de Calendar, así que el
 * calendario no podía funcionar por muchos permisos que se le dieran a la
 * cuenta en Google. Y como nada de aquí puede tumbar un pedido, se callaba.
 *
 * Lo que se comprueba es que ninguna de las formas de no tener credencial
 * lanza: un `throw` aquí sí llegaría a la ruta que crea el pedido.
 */
describe("probarCalendario sin credenciales", () => {
  const antes = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    process.env = { ...antes };
  });

  it("sin calendario puesto, lo dice y no toca nada más", async () => {
    delete process.env.GOOGLE_CALENDAR_ID;
    const { probarCalendario } = await import("../gcal");
    expect(await probarCalendario("2026-09-01")).toEqual({ estado: "sin-configurar" });
  });

  it("con calendario pero sin cuenta de servicio, no lanza", async () => {
    process.env.GOOGLE_CALENDAR_ID = "x@group.calendar.google.com";
    delete process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
    delete process.env.FIREBASE_ADMIN_PRIVATE_KEY;
    const { probarCalendario } = await import("../gcal");
    expect(await probarCalendario("2026-09-01")).toEqual({ estado: "sin-credencial" });
  });

  it("con una clave que no sirve, tampoco lanza", async () => {
    process.env.GOOGLE_CALENDAR_ID = "x@group.calendar.google.com";
    process.env.FIREBASE_ADMIN_CLIENT_EMAIL = "a@b.iam.gserviceaccount.com";
    process.env.FIREBASE_ADMIN_PRIVATE_KEY = "-----BEGIN PRIVATE KEY-----\nesto-no-es-una-clave\n-----END PRIVATE KEY-----";
    const { probarCalendario } = await import("../gcal");
    expect(await probarCalendario("2026-09-01")).toEqual({ estado: "sin-credencial" });
  });

  it("borrar la prueba con el calendario apagado cuenta como hecho", async () => {
    delete process.env.GOOGLE_CALENDAR_ID;
    const { borrarPrueba } = await import("../gcal");
    expect(await borrarPrueba()).toBe(true);
  });
});
