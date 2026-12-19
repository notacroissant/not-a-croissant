import { queueOrderWhatsapp } from "./orderWhatsapp";
import "server-only";
import { bloqueoDeFecha, normalizarBloqueadas, type PedidoDelDia } from "./agenda";
import { deliverySchedule, effectiveTimeSlot, isDeliveryDate, isTimeSlot, validServiceDate, type TimeSlot } from "./serviceSchedule";
import type { Order } from "./types";
import { movedDueDate } from "./paymentTerms";

export class ServiceScheduleError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

/** Shared scheduling transaction. Staff may agree a one-order delivery exception
 * without opening that date to the public. Capacity still applies. */
export async function scheduleOrder(tx: FirebaseFirestore.Transaction, db: FirebaseFirestore.Firestore, order: Order, date: string, requestedSlot: TimeSlot | null | undefined, now: number) {
  if (!validServiceDate(date)) throw new ServiceScheduleError("Selecciona una fecha válida.", 400);
  if (requestedSlot != null && !isTimeSlot(requestedSlot)) throw new ServiceScheduleError("Selecciona una franja válida.", 400);
  if (order.cancelledAt || order.paymentStatus === "refunded") throw new ServiceScheduleError("Este pedido está cancelado o reembolsado.");
  const timeSlot = requestedSlot === undefined ? effectiveTimeSlot(order) : requestedSlot;
  if (order.confirmedDate === date && effectiveTimeSlot(order) === timeSlot && (order.confirmedTimeSlot ?? null) === timeSlot) return { order, changed: false };
  const dayLock = db.doc(`counters/order-day-${date}`);
  await tx.get(dayLock);
  const cfg = (await tx.get(db.doc("config/store"))).data() ?? {};
  if (order.confirmedDate !== date) {
    const requested = await tx.get(db.collection("orders").where("pickupDate", "==", date));
    const confirmed = await tx.get(db.collection("orders").where("confirmedDate", "==", date));
    const others = new Map([...requested.docs, ...confirmed.docs].filter(d => d.id !== order.id).map(d => [d.id, d.data() as PedidoDelDia]));
    const reason = bloqueoDeFecha(date, order.dozens || 0, { blockedDates: normalizarBloqueadas(cfg.blockedDates), maxDozensPerDay: Number(cfg.maxDozensPerDay) || 0 }, [...others.values()]);
    if (reason) throw new ServiceScheduleError(reason);
  }
  const update = { ...movedDueDate(order, date), confirmedDate: date, dateConfirmedAt: now, timeSlot, confirmedTimeSlot: timeSlot,
    deliveryException: order.fulfillment === "delivery" && !isDeliveryDate(date, deliverySchedule(cfg)) };
  tx.set(dayLock, { updatedAt: now });
  tx.update(db.doc(`orders/${order.id}`), update);
  queueOrderWhatsapp(tx, order, { ...order, ...update });
  tx.set(db.doc(`kitchenOrders/${order.id}`), { approvedSignature: null, lastAction: null }, { merge: true });
  return { order: { ...order, ...update }, changed: true };
}

