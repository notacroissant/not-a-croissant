import { describe, it, expect } from "vitest";
import {
  cotejar,
  admitePropinaAutomatica,
  fraseDeVeredicto,
  montoDelComprobante,
  montoGuardable,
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

  it("identifica la transferencia entre comisiones y saldo", () => {
    expect(montoDelComprobante("Fee $1.50\nYou sent $60.00")).toBe(6000);
    expect(montoDelComprobante("You sent $60.00\nFee $1.50")).toBe(6000);
    expect(montoDelComprobante("Available balance $4,000.00\nYou sent $60.00")).toBe(6000);
    expect(montoDelComprobante("Amount sent\n$60.00\nBalance $4,000.00")).toBe(6000);
  });

  it("no elige entre varias transferencias ni confunde un saldo aislado con un pago", () => {
    expect(montoDelComprobante("You sent $60.00\nYou sent $80.00")).toBeNull();
    expect(montoDelComprobante("Zelle\n$60.00\n$80.00")).toBeNull();
    expect(montoDelComprobante("Available balance $4,000.00")).toBeNull();
  });

  it("lee miles sin coma y rechaza decimales truncados", () => {
    expect(montoDelComprobante("Amount sent $1250.00")).toBe(125000);
    expect(montoDelComprobante("You sent $60.001")).toBeNull();
  });

  it("sin ningún importe devuelve null y no cero", () => {
    // Cero se compararía con el total y daría "no coincide" en vez de "no se
    // pudo leer", que son dos cosas distintas para quien lo lee.
    expect(montoDelComprobante("una foto de un croissant")).toBeNull();
  });
});

describe("propina automática según el texto", () => {
  it("admite una transferencia completada en inglés o español", () => {
    expect(admitePropinaAutomatica("Zelle\nYou sent $65.00\nBalance $1,500.00")).toBe(true);
    expect(admitePropinaAutomatica("Zelle\nPago enviado\nImporte $65.00")).toBe(true);
  });
  it.each(["Pending", "Scheduled", "Failed", "Canceled", "Request", "Pendiente", "CAD"])("no automatiza un recibo %s", state => {
    expect(admitePropinaAutomatica(`Zelle\nYou sent $65.00\n${state}`)).toBe(false);
  });
  it("un importe sin estado de transferencia queda para revisión", () => {
    expect(admitePropinaAutomatica("Zelle\n$65.00")).toBe(false);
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

describe("montoGuardable", () => {
  // Nació de un fallo de verdad: el pedido guardaba el monto leído sólo si el
  // veredicto era "coincide" o "no-coincide", y al aparecer "de-mas" ese caso
  // se quedó fuera. Quien pagaba de más quedaba en el pedido como si no se
  // hubiera leído nada, y el botón de anotar la propina no salía nunca.
  it("guarda el monto siempre que se haya leído uno", () => {
    expect(montoGuardable({ estado: "coincide", leidoCents: 6000 })).toBe(6000);
    expect(montoGuardable({ estado: "de-mas", leidoCents: 6500, esperadoCents: 6000, sobranCents: 500 })).toBe(6500);
    expect(montoGuardable({ estado: "no-coincide", leidoCents: 5500, esperadoCents: 6000, faltanCents: 500 })).toBe(5500);
  });

  it("cuando no se leyó nada, no inventa un monto", () => {
    expect(montoGuardable({ estado: "ilegible" })).toBeNull();
    expect(montoGuardable({ estado: "sin-revisar" })).toBeNull();
  });

  it("un veredicto nuevo no se puede olvidar", () => {
    // La razón de que esto sea una función y no un `if` en la ruta: el estado
    // que se añada mañana entra solo si trae monto leído.
    for (const v of [cotejar(6500, 6000), cotejar(6000, 6000), cotejar(5500, 6000)]) {
      expect(montoGuardable(v), v.estado).toBe("leidoCents" in v ? v.leidoCents : null);
    }
  });
});

describe("la frase de un comprobante sin leer", () => {
  it("dice que NO se leyó, en vez de callarse", () => {
    // Callado, un comprobante sin leer se veía igual que uno leído y correcto:
    // la misma pantalla en blanco para "todo bien" y para "no se miró nada".
    const f = fraseDeVeredicto({ estado: "sin-revisar" }, (c) => `$${(c / 100).toFixed(2)}`);
    expect(f.toLowerCase()).toContain("no se ha leído");
    expect(f).toContain("Revisar");
  });
});
