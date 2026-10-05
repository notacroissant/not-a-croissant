import { describe, it, expect } from "vitest";
import { agenda, bloqueoDeFecha, diaDe, diaDisponible, docenasDelDia, esFecha, estadoDelDia, masDias, normalizarBloqueadas, UMBRAL_QUEDA_POCO, type ConfigAgenda, type PedidoDelDia, ocupaHorno, docenasSinPagar, MAX_DOCENAS_SIN_PAGAR } from "../agenda";

const SIN_TOPE: ConfigAgenda = { blockedDates: [], maxDozensPerDay: 0 };
const CON_TOPE = (n: number, cerrados: string[] = []): ConfigAgenda => ({
  blockedDates: cerrados,
  maxDozensPerDay: n,
});

const p = (o: PedidoDelDia): PedidoDelDia => o;

describe("diaDe", () => {
  it("la fecha confirmada manda sobre la que pidió el cliente", () => {
    // Si moviste el pedido del martes al jueves, las docenas pesan en el jueves.
    // Contarlas en el martes deja el jueves pareciendo libre cuando ya no lo está.
    expect(diaDe({ pickupDate: "2026-08-20", confirmedDate: "2026-08-22" })).toBe("2026-08-22");
  });

  it("sin confirmar, vale la que pidió", () => {
    expect(diaDe({ pickupDate: "2026-08-20", confirmedDate: null })).toBe("2026-08-20");
  });

  it("un pedido sin fecha no pesa en ningún día", () => {
    expect(diaDe({ pickupDate: null, confirmedDate: null })).toBeNull();
    expect(diaDe({ pickupDate: "no-es-fecha" })).toBeNull();
  });
});

describe("docenasDelDia", () => {
  const pedidos = [
    p({ pickupDate: "2026-08-22", dozens: 4 }),
    p({ pickupDate: "2026-08-22", dozens: 2.5 }),
    p({ pickupDate: "2026-08-23", dozens: 10 }),
  ];

  it("suma sólo las de ese día", () => {
    expect(docenasDelDia("2026-08-22", pedidos)).toBe(6.5);
  });

  it("un pedido cancelado no ocupa horno", () => {
    expect(docenasDelDia("2026-08-22", [...pedidos, p({ pickupDate: "2026-08-22", dozens: 99, cancelledAt: 1 })])).toBe(6.5);
  });

  it("cuenta en el día CONFIRMADO, no en el pedido", () => {
    expect(docenasDelDia("2026-08-30", [p({ pickupDate: "2026-08-22", confirmedDate: "2026-08-30", dozens: 5 })])).toBe(5);
    expect(docenasDelDia("2026-08-22", [p({ pickupDate: "2026-08-22", confirmedDate: "2026-08-30", dozens: 5 })])).toBe(0);
  });

  it("un día sin nada da cero, no NaN", () => {
    expect(docenasDelDia("2026-01-01", [p({ pickupDate: "2026-01-01", dozens: undefined })])).toBe(0);
  });
});

describe("estadoDelDia", () => {
  it("sin tope, un día siempre está libre", () => {
    const d = estadoDelDia("2026-08-22", SIN_TOPE, [p({ pickupDate: "2026-08-22", dozens: 500 })]);
    expect(d.estado).toBe("libre");
    expect(d.quedan).toBe(Infinity);
  });

  it("un día cerrado está cerrado aunque le quepan cien docenas", () => {
    // Es una decisión del obrador, no una cuenta.
    const d = estadoDelDia("2026-08-22", CON_TOPE(100, ["2026-08-22"]), []);
    expect(d.estado).toBe("cerrado");
    expect(d.quedan).toBe(0);
  });

  it("lleno cuando ya no cabe nada", () => {
    const d = estadoDelDia("2026-08-22", CON_TOPE(10), [p({ pickupDate: "2026-08-22", dozens: 10 })]);
    expect(d.estado).toBe("lleno");
    expect(d.quedan).toBe(0);
  });

  it("pasarse del tope no da un «quedan» negativo", () => {
    // Se puede pasar: el obrador carga pedidos a mano sin mirar el cupo.
    const d = estadoDelDia("2026-08-22", CON_TOPE(10), [p({ pickupDate: "2026-08-22", dozens: 14 })]);
    expect(d.estado).toBe("lleno");
    expect(d.quedan).toBe(0);
    expect(d.usadas).toBe(14);
  });

  it("avisa cuando queda poco", () => {
    const d = estadoDelDia("2026-08-22", CON_TOPE(10), [p({ pickupDate: "2026-08-22", dozens: 10 - UMBRAL_QUEDA_POCO })]);
    expect(d.estado).toBe("queda-poco");
    expect(d.quedan).toBe(UMBRAL_QUEDA_POCO);
  });

  it("con sitio de sobra, libre", () => {
    expect(estadoDelDia("2026-08-22", CON_TOPE(30), [p({ pickupDate: "2026-08-22", dozens: 4 })]).estado).toBe("libre");
  });
});

describe("diaDisponible", () => {
  it("un día cerrado o lleno no está disponible", () => {
    expect(diaDisponible("2026-08-22", CON_TOPE(10, ["2026-08-22"]), [])).toBe(false);
    expect(diaDisponible("2026-08-22", CON_TOPE(10), [p({ pickupDate: "2026-08-22", dozens: 10 })])).toBe(false);
  });

  it("«queda poco» sigue estando disponible", () => {
    expect(diaDisponible("2026-08-22", CON_TOPE(10), [p({ pickupDate: "2026-08-22", dozens: 8 })])).toBe(true);
  });
});

describe("bloqueoDeFecha", () => {
  it("rechaza una fecha que no es una fecha", () => {
    expect(bloqueoDeFecha("mañana", 1, SIN_TOPE, [])).toMatch(/no vale/i);
    expect(bloqueoDeFecha(null, 1, SIN_TOPE, [])).toMatch(/no vale/i);
  });

  it("rechaza un día cerrado", () => {
    expect(bloqueoDeFecha("2026-08-22", 1, CON_TOPE(0, ["2026-08-22"]), [])).toMatch(/no hornea/i);
  });

  it("deja pasar un día libre", () => {
    expect(bloqueoDeFecha("2026-08-22", 5, CON_TOPE(30), [])).toBeNull();
  });

  it("mira lo que se quiere encargar, no sólo si el día está lleno", () => {
    // Un día con dos libres está disponible para quien pide una y lleno para
    // quien pide cinco.
    const orders = [p({ pickupDate: "2026-08-22", dozens: 8 })];
    expect(bloqueoDeFecha("2026-08-22", 2, CON_TOPE(10), orders)).toBeNull();
    expect(bloqueoDeFecha("2026-08-22", 5, CON_TOPE(10), orders)).toMatch(/casi no queda/i);
  });

  it("un día ya completo dice que está completo, no «casi»", () => {
    const orders = [p({ pickupDate: "2026-08-22", dozens: 10 })];
    expect(bloqueoDeFecha("2026-08-22", 1, CON_TOPE(10), orders)).toMatch(/ya está completo/i);
  });

  it("justo lo que cabe, cabe", () => {
    const orders = [p({ pickupDate: "2026-08-22", dozens: 8 })];
    expect(bloqueoDeFecha("2026-08-22", 2, CON_TOPE(10), orders)).toBeNull();
  });

  it("sin tope no rechaza por cantidad", () => {
    expect(bloqueoDeFecha("2026-08-22", 999, SIN_TOPE, [])).toBeNull();
  });
});

describe("masDias", () => {
  it("suma días sin que la zona horaria mueva la fecha", () => {
    expect(masDias("2026-08-22", 1)).toBe("2026-08-23");
    expect(masDias("2026-08-22", 0)).toBe("2026-08-22");
  });

  it("cruza el fin de mes", () => {
    expect(masDias("2026-08-31", 1)).toBe("2026-09-01");
  });

  it("cruza el fin de año", () => {
    expect(masDias("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("aguanta un año bisiesto", () => {
    expect(masDias("2028-02-28", 1)).toBe("2028-02-29");
  });
});

describe("agenda", () => {
  it("devuelve un día por cada día pedido, en orden", () => {
    const a = agenda("2026-08-22", 3, SIN_TOPE, []);
    expect(a.map((d) => d.fecha)).toEqual(["2026-08-22", "2026-08-23", "2026-08-24"]);
  });

  it("marca los cerrados y los llenos en su sitio", () => {
    const a = agenda("2026-08-22", 3, CON_TOPE(10, ["2026-08-23"]), [p({ pickupDate: "2026-08-24", dozens: 10 })]);
    expect(a.map((d) => d.estado)).toEqual(["libre", "cerrado", "lleno"]);
  });

  it("no se le pueden pedir mil días", () => {
    expect(agenda("2026-08-22", 5000, SIN_TOPE, []).length).toBeLessThanOrEqual(90);
  });

  it("cero días es una agenda vacía, no un error", () => {
    expect(agenda("2026-08-22", 0, SIN_TOPE, [])).toEqual([]);
  });
});

describe("normalizarBloqueadas", () => {
  it("quita repetidos, basura, y ordena", () => {
    expect(normalizarBloqueadas(["2026-08-23", "2026-08-22", "2026-08-22", "hola", 5, null])).toEqual([
      "2026-08-22",
      "2026-08-23",
    ]);
  });

  it("lo que no es una lista da una lista vacía", () => {
    expect(normalizarBloqueadas(undefined)).toEqual([]);
    expect(normalizarBloqueadas("2026-08-22")).toEqual([]);
  });

  it("tiene tope, para que nadie guarde un documento infinito", () => {
    const muchas = Array.from({ length: 900 }, (_, i) => masDias("2026-01-01", i));
    expect(normalizarBloqueadas(muchas).length).toBe(400);
  });
});

describe("esFecha", () => {
  it("acepta yyyy-mm-dd y nada más", () => {
    expect(esFecha("2026-08-22")).toBe(true);
    expect(esFecha("22/08/2026")).toBe(false);
    expect(esFecha("")).toBe(false);
    expect(esFecha(20260822)).toBe(false);
  });
});

describe("qué pedido ocupa horno de verdad", () => {
  // El agujero: el cupo del día se reservaba con sólo MANDAR el pedido, sin
  // pagar y sin verificar nada. Con /api/agenda diciendo cuántas docenas
  // quedaban en cada día, cualquiera llenaba el calendario entero gratis.
  const AHORA = 1_800_000_000_000;
  const hace = (ms: number) => AHORA - ms;

  it("un pedido pagado ocupa, por viejo que sea", () => {
    expect(ocupaHorno({ paymentStatus: "paid", createdAt: hace(30 * 24 * 3600_000) }, AHORA)).toBe(true);
  });

  it("un pedido con fecha confirmada por el obrador ocupa", () => {
    // Lo confirmó una persona: hay pan que hornear ese día aunque no se haya
    // cobrado todavía (las entregas se pagan después de confirmar).
    expect(ocupaHorno({ confirmedDate: "2026-09-01", createdAt: hace(10 * 24 * 3600_000) }, AHORA)).toBe(true);
  });

  it("adjuntar una imagen no conserva el cupo de un pedido vencido", () => {
    expect(ocupaHorno({ zelleProofUrl: "https://x/y.jpg", createdAt: hace(5 * 24 * 3600_000) }, AHORA)).toBe(false);
  });

  it("un comprobante reciente mantiene la gracia original sin renovarla", () => {
    const order = { zelleProofUrl: "https://x/new.jpg", createdAt: hace(119 * 60_000) };
    expect(ocupaHorno(order, AHORA)).toBe(true);
    expect(ocupaHorno(order, AHORA + 60_000)).toBe(false);
    expect(ocupaHorno({ ...order, zelleProofUrl: "https://x/replaced.jpg" }, AHORA + 60_000)).toBe(false);
  });

  it("un comprobante confirmado o pagado conserva su cupo después de la gracia", () => {
    const old = { zelleProofUrl: "https://x/y.jpg", createdAt: hace(5 * 24 * 3600_000) };
    expect(ocupaHorno({ ...old, confirmedDate: "2026-09-01" }, AHORA)).toBe(true);
    expect(ocupaHorno({ ...old, paymentStatus: "paid" }, AHORA)).toBe(true);
  });

  it("un pedido recién hecho ocupa mientras la persona paga", () => {
    expect(ocupaHorno({ createdAt: hace(10 * 60_000) }, AHORA)).toBe(true);
  });

  it("un pedido sin pagar y sin confirmar CADUCA", () => {
    // Es la línea que cierra el agujero.
    expect(ocupaHorno({ createdAt: hace(3 * 3600_000) }, AHORA)).toBe(false);
  });

  it("un cancelado no ocupa nunca", () => {
    expect(ocupaHorno({ paymentStatus: "paid", cancelledAt: 1, createdAt: AHORA }, AHORA)).toBe(false);
  });

  it("sin fecha de creación se cuenta: mejor pasarse que sobrevender", () => {
    // Los pedidos viejos de antes de este cambio no tienen por qué quedar
    // fuera del cupo de golpe.
    expect(ocupaHorno({ dozens: 2 }, AHORA)).toBe(true);
  });

  it("las docenas del día sólo suman lo que ocupa", () => {
    const dia = "2026-09-01";
    const pedidos = [
      { pickupDate: dia, dozens: 3, paymentStatus: "paid", createdAt: hace(9999999) },
      { pickupDate: dia, dozens: 5, createdAt: hace(3 * 3600_000) }, // caducado
      { pickupDate: dia, dozens: 2, createdAt: hace(10 * 60_000) }, // recién hecho
    ];
    expect(docenasDelDia(dia, pedidos, AHORA)).toBe(5);
  });
});

describe("lo que una persona puede tener sin pagar", () => {
  it("suma sus pedidos vivos sin pagar", () => {
    expect(docenasSinPagar([
      { dozens: 4 },
      { dozens: 2, paymentStatus: "pending" },
      { dozens: 6, paymentStatus: "paid" },
      { dozens: 3, cancelledAt: 1 },
    ])).toBe(6);
  });

  it("el tope corta el bucle de pedir y dejar caducar", () => {
    expect(MAX_DOCENAS_SIN_PAGAR).toBeGreaterThan(0);
    expect(docenasSinPagar([{ dozens: MAX_DOCENAS_SIN_PAGAR }])).toBe(MAX_DOCENAS_SIN_PAGAR);
  });

  it("sin pedidos abiertos, cero", () => {
    expect(docenasSinPagar([])).toBe(0);
  });
});
