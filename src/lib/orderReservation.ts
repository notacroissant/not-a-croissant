import { normalizeWhatsappPhone } from "./whatsappWorkspace";
import { queueOrderWhatsapp } from "./orderWhatsapp";
import type { Order } from "./types";
import "server-only";
import { adminDb } from "@/lib/firebase/admin";
import { bloqueoDeFecha, docenasSinPagar, MAX_DOCENAS_SIN_PAGAR, normalizarBloqueadas, type PedidoDelDia } from "@/lib/agenda";
import { deliveryDateWarning, deliverySchedule, publicTimeSlotWarning, serviceDateWarning } from './serviceSchedule';
import type { OrderItem } from "@/lib/types";
import { completeOrderRequest, readOrderRequest, type OrderRequest } from "@/lib/orderRequest";
import { prepareReferralConfirmation, ReferralReservationError } from "@/lib/referralServer";
import { preparePromotionConfirmation, PromotionReservationError } from "./promotionUsage";

export class OrderReservationError extends Error {}

/**
 * Stock, daily capacity and the order become visible in the same transaction.
 * The day/user counters serialize requests even when no orders exist yet.
 * Capacity is calculated from current orders, including cancellations and moves.
 */
export async function saveReservedOrder(
  ref: FirebaseFirestore.DocumentReference,
  data: FirebaseFirestore.DocumentData & {
    userId: string;
    pickupDate: string | null;
    dozens: number;
    items: OrderItem[];
  },
  attempt?: { request: OrderRequest; response: unknown }
) {
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    if (attempt) await readOrderRequest(tx, attempt.request);
    const userLock = db.doc(`counters/order-user-${data.userId}`);
    const dayLock = data.pickupDate ? db.doc(`counters/order-day-${data.pickupDate}`) : null;
    await tx.get(userLock);
    if (dayLock) await tx.get(dayLock);
    const cfg = (await tx.get(db.doc("config/store"))).data() ?? {};
    if (cfg.preordersOpen === false) {
      throw new OrderReservationError(
        typeof cfg.closedMessage === "string" && cfg.closedMessage.trim()
          ? cfg.closedMessage.trim()
          : "Estamos cerrados por el momento. Vuelve a intentarlo más adelante."
      );
    }
    const schedule = deliverySchedule(cfg);
    const deliveryWarning = deliveryDateWarning(data.pickupDate || '', data.fulfillment, schedule)
      ?? publicTimeSlotWarning(data.timeSlot, data.fulfillment, schedule);
    if (deliveryWarning) throw new OrderReservationError(deliveryWarning);
    const open = await tx.get(db.collection("orders").where("userId", "==", data.userId).where("status", "==", 0));
    const unpaid = docenasSinPagar(open.docs.map((d) => d.data() as PedidoDelDia));
    if (unpaid + data.dozens > MAX_DOCENAS_SIN_PAGAR) {
      throw new OrderReservationError("Tienes pedidos pendientes de pago. Paga o cancela alguno antes de encargar más.");
    }
    if (data.pickupDate) {
      const requested = await tx.get(db.collection("orders").where("pickupDate", "==", data.pickupDate));
      const confirmed = await tx.get(db.collection("orders").where("confirmedDate", "==", data.pickupDate));
      const byId = new Map<string, PedidoDelDia>();
      for (const snap of [requested, confirmed]) {
        for (const d of snap.docs) byId.set(d.id, d.data() as PedidoDelDia);
      }
      const reason = bloqueoDeFecha(data.pickupDate, data.dozens, {
        blockedDates: normalizarBloqueadas(cfg.blockedDates),
        maxDozensPerDay: Number(cfg.maxDozensPerDay) || 0,
      }, [...byId.values()]);
      if (reason) throw new OrderReservationError(reason);
    }

    const stockWrites: { ref: FirebaseFirestore.DocumentReference; stock: number }[] = [];
    const quantities = new Map<string, { qty: number; name: string }>();
    for (const item of data.items) {
      const prior = quantities.get(item.productId);
      quantities.set(item.productId, { qty: (prior?.qty ?? 0) + item.qty, name: item.name });
    }
    for (const [id, item] of quantities) {
      const productRef = db.doc(`products/${id}`);
      const snap = await tx.get(productRef);
      const stock = snap.data()?.stock;
      if (snap.data()?.active === false) throw new OrderReservationError(`"${item.name}" ya no está disponible.`);
      if (typeof stock !== "number") continue;
      if (!Number.isFinite(stock) || stock + 0.0000001 < item.qty) {
        throw new OrderReservationError(stock > 0
          ? `Solo quedan ${stock} de "${item.name}". Ajusta la cantidad.`
          : `"${item.name}" está agotado.`);
      }
      stockWrites.push({ ref: productRef, stock: Math.max(0, Math.round((stock - item.qty) * 12) / 12) });
    }
    // A coupon claim is only a preparation until the order is durable. Another
    // order may have received the customer's first payment while Stripe or
    // address checks were running. Recheck and seal the welcome reservation in
    // the same commit as the order, before exposing its agreed price.
    let confirmReferral: () => void;
    let confirmPromotion: () => void;
    try {
      confirmReferral = await prepareReferralConfirmation(tx, { ...data, id: ref.id });
      confirmPromotion = await preparePromotionConfirmation(tx, { ...data, id: ref.id });
    } catch (error) {
      if (error instanceof ReferralReservationError || error instanceof PromotionReservationError) throw new OrderReservationError(error.message);
      throw error;
    }
    // Recheck at the final reservation, including delayed checkout/cron work
    // and transaction retries. Existing request replays are resolved before
    // creating a new reservation; confirmations and payments do not come here.
    const now = Date.now();
    const dateWarning = serviceDateWarning(data.pickupDate || "", data.fulfillment, schedule, now);
    if (dateWarning) throw new OrderReservationError(dateWarning);
    // Keep the customer's delivery promise even if the live calendar changes.
    // Only a new reservation receives this snapshot; existing orders are untouched.
    const deliverySnapshot = data.fulfillment === "delivery" ? {
      deliveryWindowStart: schedule.deliveryWindowStart,
      deliveryWindowEnd: schedule.deliveryWindowEnd,
      timeSlot: "morning" as const,
    } : {};
    const reserved = { ...data, ...deliverySnapshot };
    // All reads precede writes. No external calls or outer state mutation:
    // Firestore may retry this callback.
    confirmReferral();
    confirmPromotion();
    tx.set(userLock, { updatedAt: now });
    if (dayLock) tx.set(dayLock, { updatedAt: now });
    for (const stock of stockWrites) tx.update(stock.ref, { stock: stock.stock });
    tx.create(ref, { ...reserved, customerPhoneE164: normalizeWhatsappPhone(data.customerPhone) });
    queueOrderWhatsapp(tx, null, { ...reserved, id: ref.id } as Order);
    if (attempt) completeOrderRequest(tx, attempt.request, attempt.response);
    return deliverySnapshot;
  }, { maxAttempts: 10 });
}

