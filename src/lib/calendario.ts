import { orderDeliveryWindow, orderTimeWindowLabel } from './serviceSchedule';
import { formatAddress } from "./format";
import type { Order } from "./types";

/**
 * Delivery y pickup, en el calendario del obrador. El título y el color
 * distinguen los dos servicios incluso en la vista compacta del teléfono.
 *
 * El delivery usa la franja guardada en el pedido, en hora de Nueva York.
 * Los retiros y pedidos antiguos sin una franja horaria acordada conservan
 * el evento de día completo; cambiar la configuración no cambia su promesa.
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
  /** Google Calendar: azul para delivery, verde para pickup. */
  colorId?: string;
  /** La dirección, para que el calendario ofrezca "cómo llegar". */
  location: string;
  /** El detalle, para cuando se abre el evento. */
  description: string;
  /** yyyy-mm-dd, fecha de servicio en Nueva York. */
  date: string;
  /** Horas locales HH:mm acordadas; sin franja, el evento es de día completo. */
  timeWindow?: { start: string; end: string };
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
export function llevaEvento(o: Pick<Order, "fulfillment" | "cancelledAt" | "pickupDate" | "confirmedDate" | "paymentStatus" | "balanceDueCents">): boolean {
  if (o.fulfillment !== "delivery" && o.fulfillment !== "pickup") return false;
  // Un pedido cancelado no se entrega: su evento se BORRA, no se deja en gris.
  // Un evento que sigue ahí es una salida que alguien puede hacer.
  if (o.cancelledAt) return false;
  if (o.fulfillment === "delivery" && (o.paymentStatus !== "paid" || (o.balanceDueCents ?? 0) > 0)) return false;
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
  const pickup = o.fulfillment === "pickup";
  // Un retiro nunca usa la dirección de casa del cliente, aunque haya quedado
  // guardada de una entrega anterior. No se inventa un punto de retiro.
  const donde = !pickup && o.address ? formatAddress(o.address) : "";

  // El título lleva el número de pedido al final y no al principio: en la vista
  // de mes de un teléfono se ve media línea, y lo que hace falta ver es a quién
  // se le lleva, no un "#0042" que no dice nada sin abrirlo.
  const servicio = pickup ? "🛍️ PICKUP" : "🚚 DELIVERY";
  const summary = `${servicio} · ${nombre}${o.orderNum ? ` (${o.orderNum})` : ""}`;

  const detalle = [
    o.orderNum ? `Pedido ${o.orderNum}` : "",
    nombre,
    pickup ? "Retiro · el cliente recoge el pedido" : "Entrega a domicilio",
    `Franja: ${orderTimeWindowLabel(o)} · hora de Nueva York`,
    o.customerPhone ? `Tel. ${o.customerPhone}` : "",
    donde,
    !pickup && o.address?.instructions ? `Indicaciones: ${o.address.instructions}` : "",
    (o.items ?? []).map((i) => `${i.qty} × ${i.name}`).join(", "),
    o.paymentStatus === "paid" ? "Pagado" : "SIN PAGAR — verificar el pago antes de entregar el pedido",
    o.notes ? `Nota: ${o.notes}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const timeWindow = orderDeliveryWindow(o);
  return { id: idDeEvento(o.id), summary, colorId: pickup ? "10" : "9", location: donde, description: detalle, date, ...(timeWindow ? { timeWindow } : {}) };
}


