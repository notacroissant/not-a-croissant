import { describe, it, expect } from "vitest";
import { veredictoDePrueba, type ResultadoPrueba } from "../gcalPrueba";

const v = (r: ResultadoPrueba) => veredictoDePrueba(r);

describe("el veredicto de la prueba del calendario", () => {
  it("sólo el éxito sale como bien", () => {
    expect(v({ estado: "ok" }).ok).toBe(true);
    for (const r of [
      { estado: "sin-configurar" },
      { estado: "sin-credencial" },
      { estado: "no-llega" },
      { estado: "http", code: 404 },
      { estado: "http", code: 500 },
    ] as ResultadoPrueba[]) {
      expect(v(r).ok, JSON.stringify(r)).toBe(false);
    }
  });

  it("todos dicen qué hacer, que es para lo que existe la pantalla", () => {
    for (const r of [
      { estado: "ok" },
      { estado: "sin-configurar" },
      { estado: "sin-credencial" },
      { estado: "no-llega" },
      { estado: "http", code: 400 },
      { estado: "http", code: 401 },
      { estado: "http", code: 403 },
      { estado: "http", code: 404 },
      { estado: "http", code: 503 },
    ] as ResultadoPrueba[]) {
      const x = v(r);
      expect(x.titulo.length, JSON.stringify(r)).toBeGreaterThan(5);
      expect(x.queHacer.length, JSON.stringify(r)).toBeGreaterThan(20);
    }
  });

  it("el 404 avisa de que puede ser el ID o el permiso, no uno solo", () => {
    const x = v({ estado: "http", code: 404 });
    expect(x.queHacer).toMatch(/compartido/i);
    expect(x.queHacer).toMatch(/GOOGLE_CALENDAR_ID/);
  });

  it("el 403 manda al permiso y no al identificador", () => {
    const x = v({ estado: "http", code: 403 });
    expect(x.queHacer).toMatch(/Hacer cambios en los eventos/);
    expect(x.queHacer).not.toMatch(/GOOGLE_CALENDAR_ID/);
  });

  it("un 500 dice que no es culpa suya", () => {
    expect(v({ estado: "http", code: 502 }).queHacer).toMatch(/de Google/i);
  });

  it("un código raro no se queda sin frase", () => {
    const x = v({ estado: "http", code: 418 });
    expect(x.titulo).toContain("418");
    expect(x.queHacer.length).toBeGreaterThan(20);
  });
});

/**
 * Dos fallos con el mismo código y arreglos en sitios distintos. Separarlos es
 * la diferencia entre encender una API en un minuto y pelearse una hora con los
 * permisos de compartir, que fue exactamente lo que pasó.
 */
describe("un 403 no es siempre lo mismo", () => {
  it("con el motivo de la API apagada, manda a encenderla", () => {
    const x = v({ estado: "http", code: 403, motivo: "accessNotConfigured" });
    expect(x.titulo).toMatch(/API de Calendar/i);
    expect(x.queHacer).toMatch(/Habilitar|Biblioteca/);
    expect(x.queHacer).not.toMatch(/Hacer cambios en los eventos/);
  });

  it("Google también lo llama SERVICE_DISABLED", () => {
    expect(v({ estado: "http", code: 403, motivo: "SERVICE_DISABLED" }).titulo).toMatch(/API de Calendar/i);
  });

  it("sin motivo, sigue siendo el del permiso del calendario", () => {
    expect(v({ estado: "http", code: 403 }).queHacer).toMatch(/Hacer cambios en los eventos/);
  });

  it("un motivo cualquiera no se confunde con la API apagada", () => {
    const x = v({ estado: "http", code: 403, motivo: "forbiddenForNonOrganizer" });
    expect(x.queHacer).toMatch(/Hacer cambios en los eventos/);
  });

  it("el motivo de la API apagada en un 404 no cambia nada: eso no es la API", () => {
    expect(v({ estado: "http", code: 404, motivo: "accessNotConfigured" }).queHacer).toMatch(/compartido/i);
  });
});
