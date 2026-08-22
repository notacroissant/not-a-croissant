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
  const re = /\$\s?(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?/g;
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
 * De todos los importes de la captura se elige **el mayor**, y no el primero.
 * En un comprobante de Zelle el importe enviado es el número grande; los otros
 * que suelen aparecer —un saldo disponible, una comisión, un límite— son o
 * mucho mayores o mucho menores, y el primero en el texto depende de por dónde
 * empezó a leer el reconocedor, que cambia con cada captura.
 *
 * Elegir el mayor falla si la captura enseña el saldo de la cuenta. Es una
 * equivocación que se ve al instante —"el comprobante dice $4.312,00"— y que
 * termina en un aviso, no en un cobro. La alternativa, elegir el primero, falla
 * de formas que NO se ven.
 */
export function montoDelComprobante(texto: string): number | null {
  const montos = montosEnTexto(texto);
  if (montos.length === 0) return null;
  return Math.max(...montos);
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
      return `Pagó ${fmt(v.sobranCents)} de más: el comprobante dice ${fmt(v.leidoCents)} y el pedido son ${fmt(v.esperadoCents)}.`;
    case "no-coincide":
      return `Faltan ${fmt(v.faltanCents)}: el comprobante dice ${fmt(v.leidoCents)} y el pedido son ${fmt(v.esperadoCents)}. Míralo antes de marcarlo pagado.`;
    case "ilegible":
      return "No se pudo leer el monto de esta captura. Compruébalo tú.";
    case "sin-revisar":
      // Se dice en voz alta, y no se calla. Callarlo hacía que un comprobante
      // sin leer se viera EXACTAMENTE igual que uno leído y correcto: la misma
      // pantalla en blanco para "todo bien" y para "no se miró nada".
      return "Este comprobante no se ha leído. Compruébalo tú, o toca Revisar.";
  }
}
