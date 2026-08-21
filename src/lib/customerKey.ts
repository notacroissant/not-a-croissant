import { phoneDigits } from "./phone";
import { MANUAL_USER_ID, UNKNOWN_CUSTOMER_KEY } from "./userDelete";

/**
 * Con qué se agrupa la lista de Clientes.
 *
 * El problema que resuelve: un pedido cargado a mano no tiene cuenta, y la
 * aplicación lo guarda con la marca `manual` — la MISMA para todos. La pestaña
 * agrupaba por esa marca, así que se creía que todos los pedidos manuales eran
 * una sola persona: el café que compra cada semana y la clienta de Instagram
 * salían revueltos en una tarjeta, con los totales sumados y el nombre del
 * primero que se cargó.
 *
 * Y es justo donde más duele: los mayoristas son manuales por definición, así
 * que el cliente del que más falta hace una ficha era el único que no la tenía.
 *
 * Quien tiene cuenta se sigue agrupando por su cuenta. Quien no, por su
 * contacto: email, si no teléfono, si no el nombre.
 */

/** Prefijo de las claves sin cuenta. Explícito para que no pueda chocar con
 *  un identificador de cuenta, y para que en la base de datos se lea qué es. */
export const MANUAL_KEY_PREFIX = "manual:";

/**
 * El contacto por el que se reconoce a alguien que no tiene cuenta.
 *
 * El teléfono se reduce a dígitos a propósito: desde que el campo formatea
 * solo, la misma persona puede estar guardada como "(212) 555-1234" en un
 * pedido y como "2125551234" en otro. Sin normalizar, saldrían dos fichas del
 * mismo cliente — que es el error que estamos arreglando, otra vez.
 */
export function contactKeyOf(o: {
  customerEmail?: string | null;
  customerPhone?: string | null;
  customerName?: string | null;
}): string {
  const email = (o.customerEmail ?? "").trim().toLowerCase();
  if (email) return email;
  const phone = phoneDigits(o.customerPhone);
  if (phone.length >= 7) return phone;
  return (o.customerName ?? "").trim().toLowerCase();
}

/** La clave con la que este pedido entra en la lista de Clientes. */
export function customerKeyOf(o: {
  userId?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  customerName?: string | null;
}): string {
  const uid = (o.userId ?? "").trim();
  if (uid && uid !== MANUAL_USER_ID) return uid;
  const contacto = contactKeyOf(o);
  return contacto ? MANUAL_KEY_PREFIX + contacto : UNKNOWN_CUSTOMER_KEY;
}

/** ¿Esta ficha es de alguien sin cuenta (un pedido cargado a mano)? */
export function isManualKey(key: string): boolean {
  return (key ?? "").startsWith(MANUAL_KEY_PREFIX);
}
