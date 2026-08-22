import { describe, it, expect } from "vitest";
import { avisoDeFecha, estadoDe, primerosLibres, type DiaAgenda } from "../../components/useAgenda";

const d = (fecha: string, estado: DiaAgenda["estado"], quedan: number | null): DiaAgenda => ({ fecha, estado, quedan });

const DIAS: DiaAgenda[] = [
  d("2026-08-22", "cerrado", 0),
  d("2026-08-23", "lleno", 0),
  d("2026-08-24", "queda-poco", 2),
  d("2026-08-25", "libre", 20),
  d("2026-08-26", "libre", 20),
];

describe("avisoDeFecha", () => {
  it("un día cerrado se dice antes de pagar, no después", () => {
    expect(avisoDeFecha(DIAS, "2026-08-22", 1)).toMatch(/no horneamos/i);
  });

  it("un día completo también", () => {
    expect(avisoDeFecha(DIAS, "2026-08-23", 1)).toMatch(/completo/i);
  });

  it("un día libre no molesta a nadie", () => {
    expect(avisoDeFecha(DIAS, "2026-08-25", 5)).toBeNull();
  });

  it("mira lo que hay en el carrito, no sólo el día", () => {
    // Caben dos: quien pide una pasa, quien pide cinco no.
    expect(avisoDeFecha(DIAS, "2026-08-24", 1)).toBeNull();
    expect(avisoDeFecha(DIAS, "2026-08-24", 5)).toMatch(/casi no queda/i);
  });

  it("justo lo que cabe, cabe", () => {
    expect(avisoDeFecha(DIAS, "2026-08-24", 2)).toBeNull();
  });

  it("sin tope no rechaza por cantidad", () => {
    expect(avisoDeFecha([d("2026-08-25", "libre", null)], "2026-08-25", 999)).toBeNull();
  });

  it("un día del que no sabemos nada se deja pedir", () => {
    // Si /api/agenda se cayó, la tienda NO se cierra: el servidor rechaza igual
    // lo que no cabe, y lo peor que pasa es el rechazo del final de siempre.
    expect(avisoDeFecha([], "2026-08-22", 5)).toBeNull();
    expect(avisoDeFecha(DIAS, "2027-01-01", 5)).toBeNull();
  });
});

describe("primerosLibres", () => {
  it("ofrece los primeros días donde SÍ cabe lo del carrito", () => {
    expect(primerosLibres(DIAS, 5)).toEqual(["2026-08-25", "2026-08-26"]);
  });

  it("con poco en el carrito, el «queda poco» también sirve", () => {
    expect(primerosLibres(DIAS, 1)).toEqual(["2026-08-24", "2026-08-25", "2026-08-26"]);
  });

  it("no ofrece cerrados ni llenos", () => {
    expect(primerosLibres(DIAS, 1)).not.toContain("2026-08-22");
    expect(primerosLibres(DIAS, 1)).not.toContain("2026-08-23");
  });

  it("no ofrece más de los que se le piden", () => {
    expect(primerosLibres(DIAS, 1, 2)).toHaveLength(2);
  });

  it("sin agenda no inventa días", () => {
    expect(primerosLibres([], 1)).toEqual([]);
  });
});

describe("estadoDe", () => {
  it("encuentra el día, o dice que no sabe", () => {
    expect(estadoDe(DIAS, "2026-08-23")?.estado).toBe("lleno");
    expect(estadoDe(DIAS, "2030-01-01")).toBeNull();
  });
});
