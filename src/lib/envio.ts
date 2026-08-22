import { fmtCents } from "./format";

/**
 * Cuánto se cobra por llevar un pedido. Una sola regla, un solo sitio.
 *
 * Vivía repartida entre la ruta del pedido manual y la del formulario, y ahora
 * la necesita también la edición —cuando un pedido pasa de retiro a domicilio
 * aparece un envío que antes no existía—. Tres copias de una regla de dinero
 * son tres oportunidades de que digan cosas distintas.
 */

/**
 * Tope del envío que se puede escribir a mano: $500.
 *
 * No es una regla del negocio, es una red contra el dedo gordo. Un envío a un
 * mayorista de Nueva York no llega a eso ni cruzando la ciudad, y sin tope un
 * "5000" tecleado de más se convierte en una factura de cincuenta mil dólares
 * mandada de verdad a un cliente de verdad.
 */
export const MAX_ENVIO_A_MANO_CENTS = 50_000;

export interface PedidoParaEnvio {
  fulfillment: "pickup" | "delivery";
  wholesale?: boolean;
}

/**
 * ¿En este pedido el envío lo escribe una persona?
 *
 * Sólo en los mayoristas a domicilio. La tarifa plana de la casa está pensada
 * para el cliente de mostrador, que está en el barrio; un mayorista puede estar
 * a diez cuadras o en otro condado, y cobrarles lo mismo a los dos es cobrarle
 * mal a uno de los dos.
 *
 * Es mayorista **y** a domicilio, no sólo a domicilio: si no, el importe de un
 * pedido cualquiera dejaría de ser una decisión del negocio y pasaría a ser lo
 * que venga escrito en la petición.
 */
export function envioSeEscribe(o: PedidoParaEnvio): boolean {
  return o.fulfillment === "delivery" && o.wholesale === true;
}

/** Por qué NO vale este envío escrito a mano, en una frase, o null. */
export function envioBlocker(raw: unknown): string | null {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 0 || n > MAX_ENVIO_A_MANO_CENTS) {
    return `El envío tiene que ser un importe entre $0 y ${fmtCents(MAX_ENVIO_A_MANO_CENTS)}.`;
  }
  return null;
}

/**
 * El envío que le toca a este pedido.
 *
 * `aMano` sólo se mira si el pedido es de los que lo escriben; en cualquier
 * otro manda la tarifa de la casa, venga lo que venga en la petición. Y un
 * retiro no paga envío jamás.
 *
 * Cero es una respuesta válida y no un olvido: hay mayoristas a los que no se
 * les cobra el viaje.
 */
export function envioCents(o: PedidoParaEnvio, tarifaCasaCents: number, aMano?: unknown): number {
  if (o.fulfillment !== "delivery") return 0;
  const casa = Math.max(0, Math.floor(Number(tarifaCasaCents) || 0));
  if (!envioSeEscribe(o) || aMano === undefined || aMano === null) return casa;
  if (envioBlocker(aMano)) return casa;
  return Math.max(0, Math.floor(Number(aMano)));
}
