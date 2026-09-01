import { describe, it, expect } from "vitest";
import {
  CORREOS,
  CORREOS_POR_ID,
  MAX_AVISOS_INTERNOS,
  avisosInternos,
  correosApagados,
  esCorreoId,
  estaApagado,
} from "../correos";

describe("el catálogo", () => {
  it("no repite ningún id", () => {
    expect(new Set(CORREOS.map((c) => c.id)).size).toBe(CORREOS.length);
  });

  it("le escribe la consecuencia a todos, también a los inofensivos", () => {
    for (const c of CORREOS) expect(c.consecuencia.length).toBeGreaterThan(20);
  });

  it("la invitación al equipo no se puede apagar", () => {
    expect(CORREOS_POR_ID["invitacion-equipo"].apagable).toBe(false);
  });
});

describe("los apagados", () => {
  it("sin documento, no hay ninguno apagado", () => {
    expect(correosApagados(null)).toEqual([]);
    expect(correosApagados({})).toEqual([]);
  });

  it("descarta nombres que no son correos", () => {
    expect(correosApagados({ apagados: ["pedido-recibido", "inventado", 7, null] })).toEqual([
      "pedido-recibido",
    ]);
  });

  it("un correo sin interruptor no se apaga ni escribiéndolo a mano", () => {
    expect(correosApagados({ apagados: ["invitacion-equipo"] })).toEqual([]);
    expect(estaApagado({ apagados: ["invitacion-equipo"] }, "invitacion-equipo")).toBe(false);
  });

  it("estaApagado responde por el correo que se le pregunta", () => {
    const d = { apagados: ["estado-entregado"] };
    expect(estaApagado(d, "estado-entregado")).toBe(true);
    expect(estaApagado(d, "estado-listo")).toBe(false);
  });

  it("un campo con la forma equivocada no apaga nada", () => {
    expect(correosApagados({ apagados: "pedido-recibido" })).toEqual([]);
  });
});

describe("las direcciones de los avisos internos", () => {
  it("sin documento, la lista está vacía", () => {
    expect(avisosInternos(null)).toEqual([]);
  });

  it("normaliza a minúsculas y quita espacios", () => {
    expect(avisosInternos({ avisosInternos: ["  Hola@Ejemplo.COM "] })).toEqual(["hola@ejemplo.com"]);
  });

  it("quita repetidas aunque vengan escritas distinto", () => {
    expect(avisosInternos({ avisosInternos: ["a@b.com", "A@B.COM"] })).toEqual(["a@b.com"]);
  });

  it("descarta lo que no parece una dirección", () => {
    expect(avisosInternos({ avisosInternos: ["sin-arroba", "a@b", "@b.com", "a@b.c", 5, ""] })).toEqual([]);
  });

  it("corta en el tope y no crece sin límite", () => {
    const muchas = Array.from({ length: 30 }, (_, i) => `n${i}@ejemplo.com`);
    expect(avisosInternos({ avisosInternos: muchas })).toHaveLength(MAX_AVISOS_INTERNOS);
  });
});
