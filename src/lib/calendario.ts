import { effectiveTimeSlot, timeSlotLabel } from './serviceSchedule';
import { formatAddress } from "./format";
import type { Order } from "./types";

/**
 * Las entregas a domicilio, en el calendario del obrador.
 *
 * Sólo las de domicilio: son las que tienen un sitio al que hay que ir. Un
 * pedido de retiro no es una cita — es alguien que pasa cuando pasa — y meterlo
 * llenaría el calendario de eventos que no obligan a nada, que es la forma más
 * rápida de que se deje de mirar.
 *
 * **Un pedido tiene fecha pero no hora.** No existe en ningún sitio de la
 * aplicación: ni el cliente la elige ni el panel la pregunta. Así que el evento
 * es de DÍA COMPLETO, y eso es lo honesto. Inventar un "9:00" pondría en el
 * calendario una hora que nadie acordó, y a la tercera vez alguien saldría a
 * repartir a esa hora creyendo que era lo pactado.
 *
 * El id del evento se deriva del id del pedido, y de ahí sale todo lo demás:
 * crear, actualizar y borrar son la misma operación repetida sin miedo. Un
 * pedido movido de fecha mueve SU evento en vez de dejar dos, y volver a
 * sincronizar diez veces deja el calendario igual que sincronizar una.
 */

export interface EventoEntrega {
  /** El id en Google, derivado del pedido. Estable entre sincronizaciones. */
  id: string;
  /** El título, que es lo único que se lee en la vista de mes. */
  summary: string;
  /** La dirección, para que el calendario ofrezca "cómo llegar". */
  location: string;
  /** El detalle, para cuando se abre el evento. */
  description: string;
  /** yyyy-mm-dd. Evento de día completo: un pedido no tiene hora. */
  date: string;
}

/**
 * El id de Google para el evento de un pedido.
 *
 * Google exige base32hex: dígitos del 0 al 9 y letras de la 'a' a la 'v', entre
 * 5 y 1024 caracteres. Un id de Firestore trae mayúsculas y letras fuera de ese
 * rango, así que se codifica; sin esto, Google rechaza el evento con un 400 que
 * no dice por qué.
 */
export function idDeEvento(orderId: string): string {
  const limpio = String(orderId ?? "");
  if (!limpio) return "";
  let out = "";
  for (const ch of limpio) {
    // Cada carácter, a dos dígitos base32hex. Determinista y reversible, que es
    // lo único que importa: el mismo pedido tiene que dar siempre el mismo id.
    const n = ch.codePointAt(0)! % 1024;
    out += n.toString(32).padStart(2, "0");
  }
  return ("nac" + out).slice(0, 1024);
}

/** ¿Este pedido debe tener un evento en el calendario? */
export function llevaEvento(o: Pick<Order, "fulfillment" | "cancelledAt" | "pickupDate" | "confirmedDate">): boolean {
  if (o.fulfillment !== "delivery") return false;
  // Un pedido cancelado no se entrega: su evento se BORRA, no se deja en gris.
  // Un evento que sigue ahí es una salida que alguien puede hacer.
  if (o.cancelledAt) return false;
  return !!(o.confirmedDate || o.pickupDate);
}

/** Qué día se entrega: la fecha confirmada manda sobre la que pidió el cliente. */
export function diaDeEntrega(o: Pick<Order, "pickupDate" | "confirmedDate">): string | null {
  const d = o.confirmedDate || o.pickupDate;
  return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
}

/** El evento de un pedido, o null si no le toca ninguno. */
export function eventoDeEntrega(o: Order): EventoEntrega | null {
  if (!llevaEvento(o)) return null;
  const date = diaDeEntrega(o);
  if (!date) return null;

  const nombre = (o.customerName || "").trim() || "Cliente";
  const donde = o.address ? formatAddress(o.address) : "";

  // El título lleva el número de pedido al final y no al principio: en la vista
  // de mes de un teléfono se ve media línea, y lo que hace falta ver es a quién
  // se le lleva, no un "#0042" que no dice nada sin abrirlo.
  const summary = `🥐 Entrega · ${nombre}${o.orderNum ? ` (${o.orderNum})` : ""}`;

  const detalle = [
    o.orderNum ? `Pedido ${o.orderNum}` : "",
    nombre,
    `Franja: ${timeSlotLabel(effectiveTimeSlot(o))} · hora de Nueva York`,
    o.customerPhone ? `Tel. ${o.customerPhone}` : "",
    donde,
    o.address?.instructions ? `Indicaciones: ${o.address.instructions}` : "",
    (o.items ?? []).map((i) => `${i.qty} × ${i.name}`).join(", "),
    o.paymentStatus === "paid" ? "Pagado" : "SIN PAGAR — cobrar al entregar",
    o.notes ? `Nota: ${o.notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return { id: idDeEvento(o.id), summary, location: donde, description: detalle, date };
}

