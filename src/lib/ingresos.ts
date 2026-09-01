import type { Order } from "./types";

/**
 * Lo que de verdad entró por un pedido.
 *
 * Existe porque el total de un pedido y el dinero que recibiste dejaron de ser
 * la misma cifra el día que apareció la propina. Si Ventas sigue sumando
 * `totalCents`, un cliente que paga $65 por un pedido de $60 hace que tus
 * ingresos digan $60 — y el banco nunca cuadra con el panel.
 *
 * La propina se GUARDA aparte del total y no dentro, y eso es lo que hace que
 * esto funcione: el pedido sigue costando lo que cuesta, así que editarlo,
 * reembolsarlo o facturarlo no la tocan. Metida en el total, la primera edición
 * del pedido la borraría sin que nadie se enterara.
 *
 * Guardarla aparte no es contarla aparte: en las cuentas suma como una venta
 * más —es dinero del obrador igual que el pan— y por eso entra en los ingresos,
 * en el ticket promedio y en el desglose por método de pago. `totalPropinas`
 * existe sólo para poder ENSEÑAR cuánta de esa venta vino de propinas, no para
 * restarla de ningún sitio.
 */

/** La propina anotada en un pedido, saneada. */
export function propinaDe(o: Pick<Order, "tipCents">): number {
  const n = Math.floor(Number(o.tipCents) || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Lo que se devolvió de un pedido, saneado.
 *
 * Un reembolso ENTERO pone el pedido en "reembolsado" y con eso se cae solo de
 * las cuentas, porque Ventas sólo mira los pagados. Pero uno PARCIAL —diez
 * dólares de un pedido de sesenta— deja el pedido en "pagado" con la
 * devolución anotada aquí. Ese es el que hay que restar a mano.
 */
export function reembolsadoDe(o: Pick<Order, "refundedCents">): number {
  const n = Math.floor(Number(o.refundedCents) || 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export type PedidoConIngreso = Pick<Order, "totalCents" | "tipCents" | "refundedCents">;

/**
 * El dinero que entró por este pedido: lo que costó, más lo que dejó de más,
 * MENOS lo que se le devolvió.
 *
 * Lo del reembolso faltaba, y era un error en los libros y no un detalle. Un
 * pedido devuelto a medias sigue marcado como pagado —a propósito: se cobró—
 * así que seguía sumando por su importe entero. Cada devolución parcial
 * inflaba las ventas, el resumen semanal, la ganancia neta y el CSV que acaba
 * en manos del contable, exactamente por lo devuelto. Y no se nota mirando:
 * el número sale, sólo que de más.
 *
 * Se corta en cero por si acaso. La ruta de reembolsos no deja devolver más de
 * lo cobrado, pero un ingreso negativo restando de la suma del mes sería un
 * agujero mucho más difícil de encontrar que un cero.
 */
export function ingresoDe(o: PedidoConIngreso): number {
  const total = Math.max(0, Math.floor(Number(o.totalCents) || 0));
  return Math.max(0, total + propinaDe(o) - reembolsadoDe(o));
}

/** Lo que entró por un montón de pedidos. */
export function totalIngresos(orders: PedidoConIngreso[]): number {
  return orders.reduce((a, o) => a + ingresoDe(o), 0);
}

/** Lo devuelto en un montón de pedidos, para poder enseñarlo aparte. */
export function totalReembolsado(orders: Pick<Order, "refundedCents">[]): number {
  return orders.reduce((a, o) => a + reembolsadoDe(o), 0);
}

/** Lo que se llevó en propinas, para poder mirarlo aparte de la venta. */
export function totalPropinas(orders: Pick<Order, "tipCents">[]): number {
  return orders.reduce((a, o) => a + propinaDe(o), 0);
}
