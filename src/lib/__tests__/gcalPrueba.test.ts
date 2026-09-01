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
