import { describe, it, expect } from "vitest";
import {
  cotejar,
  fraseDeVeredicto,
  montoDelComprobante,
  montosEnTexto,
  revisarComprobante,
} from "../comprobante";
import { fmtCents } from "../format";

/**
 * Los textos son los que devuelve un lector de imágenes sobre capturas de Zelle
 * de verdad: sin puntuación fiable, con los saltos de línea donde caen y con lo
 * que el banco decida enseñar alrededor del importe.
 */
const ZELLE_TIPICO = `Zelle®
You sent $60.00
to Ana Belén
Aug 22, 2026
Confirmation ID 1234567890`;

describe("montosEnTexto", () => {
  it("saca los importes con signo de dólar", () => {
    expect(montosEnTexto("You sent $60.00 today")).toEqual([6000]);
  });

  it("entiende los miles con coma", () => {
    expect(montosEnTexto("Balance $1,250.00")).toEqual([125000]);
  });

  it("entiende un importe sin decimales", () => {
    expect(montosEnTexto("You sent $60 to Ana")).toEqual([6000]);
  });

  it("un solo decimal son décimas de dólar, no centavos sueltos", () => {
    // $60.5 son sesenta dólares con cincuenta, no con cinco.
    expect(montosEnTexto("$60.5")).toEqual([6050]);
  });

  it("aguanta un espacio entre el signo y el número", () => {
    expect(montosEnTexto("Sent $ 45.00")).toEqual([4500]);
  });

  it("IGNORA los números sin signo de dólar", () => {
    // En una captura hay fechas, teléfonos y números de confirmación, y
    // cualquiera pasaría por un importe.
    expect(montosEnTexto("Confirmation 1234567890 on 08/22/2026 to 646 555 1234")).toEqual([]);
  });

  it("saca varios cuando hay varios", () => {
    expect(montosEnTexto("Sent $60.00 · Fee $1.50")).toEqual([6000, 150]);
  });

  it("un texto vacío o basura no rompe nada", () => {
    expect(montosEnTexto("")).toEqual([]);
    expect(montosEnTexto(null as unknown as string)).toEqual([]);
    expect(montosEnTexto("$")).toEqual([]);
  });

  it("descarta un cero", () => {
    expect(montosEnTexto("$0.00")).toEqual([]);
  });
});

describe("montoDelComprobante", () => {
  it("lee el importe de una captura de Zelle de verdad", () => {
    expect(montoDelComprobante(ZELLE_TIPICO)).toBe(6000);
  });

  it("se queda con el MAYOR, no con el primero", () => {
    // El orden en que el lector recorre la imagen cambia con cada captura; el
    // importe enviado es el número grande.
    expect(montoDelComprobante("Fee $1.50\nYou sent $60.00")).toBe(6000);
    expect(montoDelComprobante("You sent $60.00\nFee $1.50")).toBe(6000);
  });

  it("sin ningún importe devuelve null y no cero", () => {
    // Cero se compararía con el total y daría "no coincide" en vez de "no se
    // pudo leer", que son dos cosas distintas para quien lo lee.
    expect(montoDelComprobante("una foto de un croissant")).toBeNull();
  });
});

describe("cotejar", () => {
  it("coincide cuando es exacto", () => {
    expect(cotejar(6000, 6000)).toEqual({ estado: "coincide", leidoCents: 6000 });
  });

  it("pagar de MENOS es lo que hay que mirar, y dice cuánto falta", () => {
    // Sin margen a propósito: un Zelle se manda por el importe exacto.
    expect(cotejar(5999, 6000)).toMatchObject({
      estado: "no-coincide", leidoCents: 5999, esperadoCents: 6000, faltanCents: 1,
    });
  });

  it("pagar de MÁS no es un problema: es una propina", () => {
    // La primera versión de esto gritaba igual por cinco de menos que por cinco
    // de más. Una alarma que salta cuando todo va bien se deja de mirar, y
    // entonces no sirve para el día que sí hay un problema.
    expect(cotejar(6500, 6000)).toMatchObject({
      estado: "de-mas", leidoCents: 6500, esperadoCents: 6000, sobranCents: 500,
    });
  });

  it("de más y de menos son estados DISTINTOS, no el mismo con otro número", () => {
    expect(cotejar(6500, 6000).estado).not.toBe(cotejar(5500, 6000).estado);
  });

  it("sin monto leído queda ilegible, no «no coincide»", () => {
    expect(cotejar(null, 6000)).toEqual({ estado: "ilegible" });
  });

  it("un monto imposible es ilegible", () => {
    expect(cotejar(0, 6000)).toEqual({ estado: "ilegible" });
    expect(cotejar(NaN, 6000)).toEqual({ estado: "ilegible" });
    expect(cotejar(-100, 6000)).toEqual({ estado: "ilegible" });
  });

  it("un total roto no da NaN", () => {
    // Con el total en cero, cualquier cobro es "de más": la cuenta sigue
    // siendo correcta aunque el pedido esté roto.
    expect(cotejar(6000, undefined as unknown as number)).toMatchObject({
      estado: "de-mas", esperadoCents: 0, sobranCents: 6000,
    });
  });
});

describe("revisarComprobante", () => {
  it("de la captura al veredicto, de una vez", () => {
    expect(revisarComprobante(ZELLE_TIPICO, 6000)).toEqual({ estado: "coincide", leidoCents: 6000 });
    expect(revisarComprobante(ZELLE_TIPICO, 4500)).toMatchObject({ estado: "de-mas", leidoCents: 6000 });
    expect(revisarComprobante(ZELLE_TIPICO, 9000)).toMatchObject({ estado: "no-coincide", leidoCents: 6000 });
  });

  it("una captura que no es un comprobante queda ilegible", () => {
    expect(revisarComprobante("hola", 6000)).toEqual({ estado: "ilegible" });
  });
});

describe("fraseDeVeredicto", () => {
  it("dice los dos números cuando falta dinero, y cuánto falta", () => {
    const f = fraseDeVeredicto({ estado: "no-coincide", leidoCents: 4500, esperadoCents: 6000, faltanCents: 1500 }, fmtCents);
    expect(f).toContain("$45.00");
    expect(f).toContain("$60.00");
    expect(f).toContain("$15.00");
  });

  it("cuando pagó de más NO manda mirar nada: dice cuánto sobra", () => {
    const f = fraseDeVeredicto({ estado: "de-mas", leidoCents: 6500, esperadoCents: 6000, sobranCents: 500 }, fmtCents);
    expect(f).toContain("$5.00");
    expect(f).not.toMatch(/míralo|cuidado|falta/i);
  });

  it("nunca AFIRMA que el pedido esté pagado", () => {
    // Esto avisa; no decide. Ninguna frase puede sonar a que cerró la venta —
    // "míralo antes de marcarlo pagado" sí vale, porque manda mirar.
    const afirma = /(est[áa]|queda|qued[óo]|ya) pagado|marcado como pagado|pago confirmado/i;
    for (const v of [
      { estado: "coincide", leidoCents: 6000 },
      { estado: "de-mas", leidoCents: 3, esperadoCents: 2, sobranCents: 1 },
      { estado: "no-coincide", leidoCents: 1, esperadoCents: 2, faltanCents: 1 },
      { estado: "ilegible" },
      { estado: "sin-revisar" },
    ] as const) {
      expect(fraseDeVeredicto(v, fmtCents)).not.toMatch(afirma);
    }
  });

  it("cuando coincide, tampoco promete: sólo dice que el número cuadra", () => {
    const f = fraseDeVeredicto({ estado: "coincide", leidoCents: 6000 }, fmtCents);
    expect(f).toContain("$60.00");
    expect(f).toMatch(/coincide/i);
  });

  it("tiene una frase para cada estado", () => {
    for (const v of [
      { estado: "coincide", leidoCents: 6000 },
      { estado: "de-mas", leidoCents: 3, esperadoCents: 2, sobranCents: 1 },
      { estado: "no-coincide", leidoCents: 1, esperadoCents: 2, faltanCents: 1 },
      { estado: "ilegible" },
      { estado: "sin-revisar" },
    ] as const) {
      expect(fraseDeVeredicto(v, fmtCents).length).toBeGreaterThan(0);
    }
  });
});
