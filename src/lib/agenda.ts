/**
 * Qué días se puede pedir, y cuánto cabe en cada uno.
 *
 * El problema que resuelve: hoy la web vende cualquier día. Si te vas de viaje,
 * si se rompe el horno, si un martes ya tienes treinta docenas comprometidas —
 * la tienda sigue tomando pedidos, y quien se come el problema eres tú al día
 * siguiente, llamando a gente para decirle que no.
 *
 * Cerrar la tienda ENTERA ya se podía; lo que faltaba era cerrar UN día. Y
 * faltaba lo otro: que el cliente vea que un día no está disponible ANTES de
 * llenar el carrito, en vez de que se lo rechacen al final.
 *
 * Todo el cálculo vive aquí, puro, porque lo necesitan tres sitios que no se
 * hablan entre sí: la web del cliente (para pintar el calendario), la ruta que
 * crea pedidos (para rechazar de verdad) y el panel (para enseñarte la semana).
 * Si la regla estuviera en cada uno, tarde o temprano dirían cosas distintas y
 * la web prometería un día que el servidor rechaza.
 */

/** Una fecha yyyy-mm-dd. Es como se guardan en el pedido. */
export type Fecha = string;

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

export function esFecha(v: unknown): v is Fecha {
  return typeof v === "string" && FECHA_RE.test(v);
}

export interface ConfigAgenda {
  /** Días concretos que el obrador cerró. */
  blockedDates: Fecha[];
  /** Docenas que caben en un día. 0 = sin tope. */
  maxDozensPerDay: number;
}

/** Lo mínimo que hace falta de un pedido para contar el cupo de un día. */
export interface PedidoDelDia {
  pickupDate?: Fecha | null;
  confirmedDate?: Fecha | null;
  dozens?: number;
  cancelledAt?: number | null;
  /** Para saber si el pedido está EN FIRME. Ver `ocupaHorno`. */
  paymentStatus?: string | null;
  zelleProofUrl?: string | null;
  createdAt?: number | null;
}

/**
 * Cuánto aguanta un pedido sin pagar ocupando sitio en el horno.
 *
 * Dos horas: lo que tarda una persona en volver y pagar, y no más. El cupo del
 * día se reservaba con sólo mandar el pedido —sin pagar, sin verificar nada— y
 * el pedido no caducaba nunca si llevaba un comprobante adjunto. Con eso,
 * cualquiera podía leer en /api/agenda cuántas docenas quedaban en cada uno de
 * los 31 días y mandar exactamente esa cantidad cada día: la tienda quedaba
 * llena y cerrada al público un mes entero, gratis.
 */
export const GRACIA_SIN_PAGAR_MS = 2 * 60 * 60 * 1000;

/**
 * ¿Este pedido ocupa horno de verdad?
 *
 * Ocupan: los pagados, los que el obrador ya confirmó a mano, y los que dicen
 * haber pagado por Zelle y esperan verificación (ahí hay una persona esperando
 * su pan, y el obrador lo ve en Pagos). Los demás sólo mientras están recién
 * hechos, para que a nadie se le llene el día mientras paga.
 */
export function ocupaHorno(o: PedidoDelDia, ahora: number = Date.now()): boolean {
  if (o.cancelledAt) return false;
  if (o.paymentStatus === "paid") return true;
  if (o.confirmedDate) return true;
  if (o.zelleProofUrl) return true;
  // Sin fecha de creación no se puede saber si caducó: se cuenta, que es el
  // lado seguro para el obrador (mejor un día que parece lleno de más que uno
  // sobrevendido).
  if (typeof o.createdAt !== "number") return true;
  return o.createdAt > ahora - GRACIA_SIN_PAGAR_MS;
}

/**
 * El día en el que de verdad se hornea este pedido.
 *
 * La confirmada manda sobre la pedida: si moviste un pedido del martes al
 * jueves, las docenas pesan en el jueves. Contarlas en el martes dejaría el
 * jueves pareciendo libre cuando ya no lo está — y ése es justo el error que
 * hace que aceptes más de lo que puedes hornear.
 */
export function diaDe(o: PedidoDelDia): Fecha | null {
  const d = o.confirmedDate || o.pickupDate;
  return esFecha(d) ? d : null;
}

/**
 * Cuántas docenas SIN PAGAR puede tener abiertas una misma persona.
 *
 * El otro lado del mismo agujero: aunque el cupo del día caduque a las dos
 * horas, alguien podía mandar pedidos en bucle y volver a llenarlo. Doce
 * docenas es más de lo que encarga un cliente de verdad sin pagar, y corta en
 * seco el bucle: para reservar más hay que pagar lo que ya se pidió.
 */
export const MAX_DOCENAS_SIN_PAGAR = 12;

/** Las docenas que esta persona tiene pedidas y sin pagar ahora mismo. */
export function docenasSinPagar(orders: PedidoDelDia[]): number {
  let total = 0;
  for (const o of orders) {
    if (o.cancelledAt) continue;
    if (o.paymentStatus === "paid") continue;
    const d = Number(o.dozens);
    if (Number.isFinite(d) && d > 0) total += d;
  }
  return Math.round(total * 100) / 100;
}

/** Las docenas ya comprometidas para un día. Ver `ocupaHorno`: no todo pedido cuenta. */
export function docenasDelDia(fecha: Fecha, orders: PedidoDelDia[], ahora: number = Date.now()): number {
  let total = 0;
  for (const o of orders) {
    if (!ocupaHorno(o, ahora)) continue;
    if (diaDe(o) !== fecha) continue;
    const d = Number(o.dozens);
    if (Number.isFinite(d) && d > 0) total += d;
  }
  // Las medias docenas dan .5: se redondea al alza sólo para comparar contra el
  // tope, porque media docena ocupa una bandeja igual que una entera.
  return Math.round(total * 100) / 100;
}

export type EstadoDia = "cerrado" | "lleno" | "queda-poco" | "libre";

export interface DiaDeAgenda {
  fecha: Fecha;
  estado: EstadoDia;
  /** Docenas comprometidas ya. */
  usadas: number;
  /** El tope del día. 0 = sin tope. */
  tope: number;
  /** Lo que todavía cabe. Infinity si no hay tope. */
  quedan: number;
}

/**
 * Cuando quedan estas docenas o menos, el día se pinta como "queda poco".
 *
 * No es un aviso decorativo: es lo que hace que alguien que quiere diez docenas
 * no elija un día donde caben dos, se ilusione, y se lleve el rechazo al final.
 */
export const UMBRAL_QUEDA_POCO = 3;

/** Cómo está un día concreto. */
export function estadoDelDia(fecha: Fecha, cfg: ConfigAgenda, orders: PedidoDelDia[]): DiaDeAgenda {
  const tope = Math.max(0, Math.floor(Number(cfg.maxDozensPerDay) || 0));
  const usadas = docenasDelDia(fecha, orders);
  const quedan = tope > 0 ? Math.max(0, tope - usadas) : Infinity;

  if ((cfg.blockedDates ?? []).includes(fecha)) {
    // Un día cerrado está cerrado aunque le quepan cien docenas: es una
    // decisión del obrador, no una cuenta.
    return { fecha, estado: "cerrado", usadas, tope, quedan: 0 };
  }
  if (tope > 0 && quedan <= 0) return { fecha, estado: "lleno", usadas, tope, quedan: 0 };
  if (tope > 0 && quedan <= UMBRAL_QUEDA_POCO) return { fecha, estado: "queda-poco", usadas, tope, quedan };
  return { fecha, estado: "libre", usadas, tope, quedan };
}

/** ¿Se puede pedir para este día? */
export function diaDisponible(fecha: Fecha, cfg: ConfigAgenda, orders: PedidoDelDia[]): boolean {
  const e = estadoDelDia(fecha, cfg, orders).estado;
  return e !== "cerrado" && e !== "lleno";
}

/**
 * Por qué NO se puede pedir para este día, en una frase para el cliente, o null.
 *
 * Lleva las docenas que se quieren encargar porque un día con dos libres está
 * disponible para quien pide una y lleno para quien pide cinco. Decir "está
 * completo" a quien cabía, o dejar pasar a quien no cabe, son el mismo error
 * visto de los dos lados.
 */
export function bloqueoDeFecha(
  fecha: unknown,
  docenas: number,
  cfg: ConfigAgenda,
  orders: PedidoDelDia[]
): string | null {
  if (!esFecha(fecha)) return "Esa fecha no vale. Elige un día del calendario.";
  const d = estadoDelDia(fecha, cfg, orders);
  if (d.estado === "cerrado") return "Ese día el obrador no hornea. Elige otro, por favor.";

  const piden = Math.max(0, Number(docenas) || 0);
  if (d.tope > 0 && d.usadas + piden > d.tope) {
    if (d.quedan <= 0) return "Ese día ya está completo. Prueba con otro.";
    return `Ese día ya casi no queda sitio: caben ${fmtDocenas(d.quedan)} más. Prueba con otro día o baja la cantidad.`;
  }
  return null;
}

function fmtDocenas(n: number): string {
  const limpio = Math.round(n * 100) / 100;
  return `${limpio} ${limpio === 1 ? "docena" : "docenas"}`;
}

/** Suma días a una fecha yyyy-mm-dd sin que la zona horaria mueva el día. */
export function masDias(fecha: Fecha, dias: number): Fecha {
  const [y, m, d] = fecha.split("-").map(Number);
  // Mediodía UTC: una fecha a medianoche se corre un día en cualquier huso al
  // oeste de Greenwich, y Nueva York lo está.
  const t = new Date(Date.UTC(y, m - 1, d, 12));
  t.setUTCDate(t.getUTCDate() + dias);
  return t.toISOString().slice(0, 10);
}

/** La agenda de los próximos `dias` días, empezando en `desde`. */
export function agenda(desde: Fecha, dias: number, cfg: ConfigAgenda, orders: PedidoDelDia[]): DiaDeAgenda[] {
  const n = Math.max(0, Math.min(90, Math.floor(dias)));
  const out: DiaDeAgenda[] = [];
  for (let i = 0; i < n; i++) out.push(estadoDelDia(masDias(desde, i), cfg, orders));
  return out;
}

/** Las fechas cerradas, limpias: sin repetidos, sin basura y en orden. */
export function normalizarBloqueadas(raw: unknown, max = 400): Fecha[] {
  if (!Array.isArray(raw)) return [];
  return [...new Set(raw.filter(esFecha))].sort().slice(0, max);
}
