/**
 * Leer el monto de un comprobante de Zelle y cotejarlo con el pedido.
 *
 * Antes de nada, lo que esto NO es: una prueba de que te pagaron. Una captura
 * se edita en un teléfono en treinta segundos, y lo único que confirma que el
 * dinero llegó sigue siendo mirar la cuenta de Zelle. Esto te ahorra comparar
 * dos números a ojo; no te ahorra mirar.
 *
 * Por eso todo lo de aquí **avisa y no decide**: ninguna función de este
 * archivo marca un pedido como pagado, ni puede. Un lector de imágenes que se
 * equivoca una vez de cada cien y que además cobra, tiene que equivocarse
 * enseñando un aviso raro, no cerrando una venta.
 *
 * La parte que habla con Google vive en vision.ts. Aquí sólo el texto: qué
 * montos hay en él, cuál es el bueno, y si cuadra. Así se puede probar con
 * capturas de verdad escritas a mano, sin llamar a nadie ni pagar nada.
 */

/** Lo que se saca de mirar una captura. */
export type VeredictoComprobante =
  /** El monto leído coincide con lo que hay que cobrar. */
  | { estado: "coincide"; leidoCents: number }
  /**
   * Pagó de MÁS. No es un problema: es una propina, o alguien que redondeó.
   *
   * Va aparte de "no coincide" a propósito, y el motivo importa: la primera
   * versión de esto comparaba a secas y gritaba igual por cinco dólares de
   * menos que por cinco de más. Una alarma que salta cuando todo va bien es una
   * alarma que se deja de mirar, y entonces no sirve para el día que sí hay un
   * problema.
   */
  | { estado: "de-mas"; leidoCents: number; esperadoCents: number; sobranCents: number }
  /** Pagó de MENOS. Esto sí hay que mirarlo antes de entregar nada. */
  | { estado: "no-coincide"; leidoCents: number; esperadoCents: number; faltanCents: number }
  /** No se pudo leer ningún monto: la foto está borrosa, cortada, o no es un comprobante. */
  | { estado: "ilegible" }
  /** Ni se intentó: la lectura está apagada o falló la llamada. */
  | { estado: "sin-revisar" };

/**
 * Todos los importes en dólares que aparecen en un texto, en centavos.
 *
 * Acepta las formas en que un banco los escribe: `$60.00`, `$1,250.00`, `60.00`
 * pegado a un `$` con espacio, y también `$60` sin decimales. Se descartan los
 * números sueltos sin `$` a propósito: en una captura de Zelle hay fechas,
 * números de teléfono y de confirmación, y cualquiera de ellos podría pasar por
 * un importe.
 */
export function montosEnTexto(texto: string): number[] {
  if (typeof texto !== "string" || !texto) return [];
  const out: number[] = [];
  // $ opcionalmente separado, miles con coma, decimales opcionales.
  const re = /\$\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?![\d.,])/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto)) !== null) {
    const enteros = Number(m[1].replace(/,/g, ""));
    if (!Number.isFinite(enteros)) continue;
    // "5" en $60.5 son cincuenta centavos, no cinco.
    const dec = m[2] ? Number(m[2].padEnd(2, "0")) : 0;
    const cents = enteros * 100 + (Number.isFinite(dec) ? dec : 0);
    if (cents > 0) out.push(cents);
  }
  return out;
}

/**
 * El monto del comprobante, o null.
 *
 * Primero busca un importe identificado como transferencia. Saldos, límites
 * y comisiones no son pagos. Si quedan varios importes posibles, pide revisión.
 */
export function montoDelComprobante(texto: string): number | null {
  if (typeof texto !== "string") return null;
  const lines = texto.split(/[\n\r·]+/).map(line => line.trim()).filter(Boolean);
  const ancillary = /\b(balance|saldo|available|disponible|fee|fees|comisi[oó]n|limit|l[ií]mite)\b/i;
  const payment = /\b(sent|paid|received|amount|enviaste|envi[oó]|enviado|enviada|recibiste|recibido|recibida|importe|monto|cantidad)\b/i;
  const identified = lines.flatMap((line, index) => {
    if (ancillary.test(line) || !payment.test(line)) return [];
    const inline = montosEnTexto(line);
    if (inline.length) return inline;
    const next = lines[index + 1] ?? "";
    return /^\$\s*\d/.test(next) && !ancillary.test(next) ? montosEnTexto(next) : [];
  });
  const candidates = [...new Set(identified.length ? identified : lines.filter(line => !ancillary.test(line)).flatMap(montosEnTexto))];
  return candidates.length === 1 ? candidates[0] : null;
}

/** Auto-register a surplus only on a readable completed-transfer receipt. */
export function admitePropinaAutomatica(texto: string): boolean {
  if (/\b(pending|scheduled|failed|cancelled|canceled|declined|request|requested|pendiente|programad[oa]|fallid[oa]|cancelad[oa]|rechazad[oa]|solicitud|solicitad[oa]|CAD|MXN|ARS|EUR)\b/i.test(texto)) return false;
  return /\b(sent|paid|received|completed|successful|enviaste|envi[oó]|enviad[oa]|recibiste|recibid[oa]|completad[oa]|exitos[oa])\b/i.test(texto)
    && montoDelComprobante(texto) !== null;
}

/**
 * ¿Cuadra lo que dice la captura con lo que hay que cobrar?
 *
 * Se compara al centavo. No hay margen de tolerancia a propósito: un Zelle se
 * manda por el importe exacto, y "casi" es justo el caso que hay que mirar.
 */
export function cotejar(leidoCents: number | null, esperadoCents: number): VeredictoComprobante {
  const esperado = Math.max(0, Math.floor(Number(esperadoCents) || 0));
  if (leidoCents === null || !Number.isFinite(leidoCents) || leidoCents <= 0) {
    return { estado: "ilegible" };
  }
  const leido = Math.floor(leidoCents);
  if (leido === esperado) return { estado: "coincide", leidoCents: leido };
  if (leido > esperado) {
    return { estado: "de-mas", leidoCents: leido, esperadoCents: esperado, sobranCents: leido - esperado };
  }
  return { estado: "no-coincide", leidoCents: leido, esperadoCents: esperado, faltanCents: esperado - leido };
}

/**
 * Lo que se guarda en el pedido de un veredicto: el monto que se leyó, o null.
 *
 * Existe porque la primera versión guardaba el monto sólo cuando el veredicto
 * era "coincide" o "no-coincide" — y al aparecer "de-mas" ese caso se quedó
 * fuera. Efecto: quien pagaba de más quedaba en el pedido como si no se hubiera
 * leído nada, y el botón de anotar la propina no salía nunca. Aquí no se puede
 * olvidar un estado nuevo: se guarda el monto siempre que se haya leído uno.
 */
export function montoGuardable(v: VeredictoComprobante): number | null {
  return "leidoCents" in v ? v.leidoCents : null;
}

/** Lee el texto de una captura y lo coteja de una vez. */
export function revisarComprobante(texto: string, esperadoCents: number): VeredictoComprobante {
  return cotejar(montoDelComprobante(texto), esperadoCents);
}

/** Cómo se cuenta el veredicto, en una frase para el obrador. */
export function fraseDeVeredicto(v: VeredictoComprobante, fmt: (c: number) => string): string {
  switch (v.estado) {
    case "coincide":
      return `El comprobante dice ${fmt(v.leidoCents)}: coincide con el pedido.`;
    case "de-mas":
      // Ni "míralo" ni "cuidado": no hay nada que arreglar. Sólo se dice
      // cuánto sobra, que es lo que hace falta para decidir si es propina.
      return `El comprobante muestra ${fmt(v.sobranCents)} de más: indica ${fmt(v.leidoCents)} y el pedido son ${fmt(v.esperadoCents)}.`;
    case "no-coincide":
      return `Faltan ${fmt(v.faltanCents)}: el comprobante dice ${fmt(v.leidoCents)} y el pedido son ${fmt(v.esperadoCents)}. Míralo antes de marcarlo pagado.`;
    case "ilegible":
      return "No se pudo leer el monto de esta captura. Compruébalo tú.";
    case "sin-revisar":
      // Se dice en voz alta, y no se calla. Callarlo hacía que un comprobante
      // sin leer se viera EXACTAMENTE igual que uno leído y correcto: la misma
      // pantalla en blanco para "todo bien" y para "no se miró nada".
      return "Este comprobante aún no se ha leído. Si la lectura automática sigue pendiente, toca Revisar.";
  }
}
