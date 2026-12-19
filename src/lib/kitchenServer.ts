import { queueOrderWhatsapp } from "./orderWhatsapp";
import "server-only";
import { prepareDeliveryPhoto, recordDeliveryPhoto } from "./deliveryPhotoServer";
import { adminDb } from "./firebase/admin";
import { buildCatalog, nextStatus } from "./catalog";
import { canMarkKitchenReady, MAX_READY_BATCH, kitchenConfig, preparationFor, productionSignature, toKitchenOrder, validKitchenDate, type KitchenData, type KitchenMeta } from "./kitchen";
import type { Order, OrderStatus } from "./types";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { prepareManualLinkClosure } from "./manualLinkLifecycle";
import { scheduleOrder, ServiceScheduleError } from "./serviceScheduleServer";
import { isTimeSlot, matchesSlot, type SlotFilter, type TimeSlot } from "./serviceSchedule";

const LIMIT = 1000;
export class KitchenError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}
function stamp(s: DocumentSnapshot): string { return s.updateTime ? `${s.updateTime.seconds}.${s.updateTime.nanoseconds}` : "0"; }
function version(order: DocumentSnapshot, meta: DocumentSnapshot, note: DocumentSnapshot, config: DocumentSnapshot): string { return [order, meta, note, config].map(stamp).join("|"); }

export async function loadKitchen(date: string, uid: string, role: "admin" | "kitchen", focusOrderId?: string): Promise<KitchenData> {
  const db = adminDb();
  // Query by service date as well as active state: old bookings and completed
  // orders for this date cannot disappear behind a 'latest 400 orders' limit.
  const [active, preferred, confirmed, configSnap, products, focused] = await Promise.all([
    db.collection("orders").where("status", "<", 4).limit(LIMIT + 1).get(),
    db.collection("orders").where("pickupDate", "==", date).limit(LIMIT + 1).get(),
    db.collection("orders").where("confirmedDate", "==", date).limit(LIMIT + 1).get(),
    db.doc("kitchenConfig/settings").get(), db.collection("products").get(),
    focusOrderId ? db.doc(`orders/${focusOrderId}`).get() : Promise.resolve(null),
  ]);
  const docs = [...new Map([...active.docs, ...preferred.docs, ...confirmed.docs, ...(focused?.exists ? [focused] : [])].map(d => [d.id, d])).values()];
  const config = kitchenConfig(configSnap.data());
  const metas = new Map<string, DocumentSnapshot>(), notes = new Map<string, DocumentSnapshot>();
  for (let i = 0; i < docs.length; i += 100) {
    const batch = docs.slice(i, i + 100);
    const [m, n] = await Promise.all([
      db.getAll(...batch.map(d => db.doc(`kitchenOrders/${d.id}`))),
      db.getAll(...batch.map(d => db.doc(`orderNotes/${d.id}`))),
    ]);
    m.forEach(d => metas.set(d.id, d)); n.forEach(d => notes.set(d.id, d));
  }
  const now = Date.now();
  return {
    date, config, role, syncedAt: now, complete: [active, preferred, confirmed].every(s => s.size <= LIMIT),
    products: buildCatalog(Object.fromEntries(products.docs.map(d => [d.id, d.data()]))).map(p => ({ id: p.id, name: p.nameEs, kind: preparationFor(p.id, config) })),
    orders: docs.map(d => {
      const m = metas.get(d.id)!, n = notes.get(d.id)!;
      const order = { ...d.data(), id: d.id } as Order;
      return toKitchenOrder(order, (m.data() || {}) as KitchenMeta, config, String(n.data()?.note || ""), version(d, m, n, configSnap), uid, role === "admin", now);
    }).sort((a, b) => a.createdAt - b.createdAt || a.orderNum.localeCompare(b.orderNum)),
  };
}

export interface KitchenReadyBatch { action: "ready-many"; date: string; slot: SlotFilter; orders: { orderId: string; version: string }[] }
export async function markKitchenOrdersReady(input: KitchenReadyBatch, uid: string, role: "admin" | "kitchen") {
  if (!validKitchenDate(input.date) || !(input.slot === "all" || input.slot === "unassigned" || isTimeSlot(input.slot))) throw new KitchenError("Selecciona una fecha y franja válidas.", 400);
  if (!input.orders.length || input.orders.length > MAX_READY_BATCH || new Set(input.orders.map(o => o.orderId)).size !== input.orders.length) throw new KitchenError(`Selecciona entre 1 y ${MAX_READY_BATCH} pedidos diferentes.`, 400);
  const db = adminDb();
  return db.runTransaction(async tx => {
    const configSnap = await tx.get(db.doc("kitchenConfig/settings"));
    // Read every selected version before any write. A stale or blocked order
    // cancels the whole batch; it can never silently prepare only part of it.
    const docs = await tx.getAll(...input.orders.flatMap(o => [db.doc(`orders/${o.orderId}`), db.doc(`kitchenOrders/${o.orderId}`), db.doc(`orderNotes/${o.orderId}`)]));
    const now = Date.now();
    const changes = input.orders.map((inputOrder, i) => {
      const [snap, metaSnap, noteSnap] = docs.slice(i * 3, i * 3 + 3);
      if (!snap.exists) throw new KitchenError("Uno de los pedidos ya no existe. Revisa la selección.", 404);
      const order = { ...snap.data(), id: snap.id } as Order;
      if (inputOrder.version !== version(snap, metaSnap, noteSnap, configSnap)) throw new KitchenError(`${order.orderNum} cambió. Revisa la selección; no se modificó ningún pedido.`);
      const view = toKitchenOrder(order, (metaSnap.data() || {}) as KitchenMeta, kitchenConfig(configSnap.data()), String(noteSnap.data()?.note || ""), inputOrder.version, uid, role === "admin", now);
      if (view.date !== input.date || !matchesSlot(view.timeSlot, input.slot)) throw new KitchenError(`${order.orderNum} no corresponde a esta fecha y franja.`);
      if (!canMarkKitchenReady(view)) throw new KitchenError(`${order.orderNum} necesita revisión o ya está listo. No se modificó ningún pedido.`);
      return { order, from: order.status, to: 2 as const, action: "ready" as const, changed: true };
    });
    for (const change of changes) {
      tx.update(db.doc(`orders/${change.order.id}`), { status: change.to, statusEditedAt: now });
      queueOrderWhatsapp(tx, change.order, { ...change.order, status: change.to });
      tx.set(db.doc(`kitchenOrders/${change.order.id}`), { lastAction: { from: change.from, to: change.to, at: now, by: uid, signature: productionSignature(change.order) } }, { merge: true });
    }
    return changes;
  });
}

export type KitchenAction = "advance" | "ready" | "undo" | "approve" | "schedule" | "confirm";
export interface KitchenChange { orderId: string; version: string; action: KitchenAction; deliveryPhoto?: string; date?: string; timeSlot?: TimeSlot | null; allowUnpaid?: boolean }
export async function changeKitchenOrder(input: KitchenChange, uid: string, role: "admin" | "kitchen") {
  if (input.deliveryPhoto != null && input.action !== "advance") throw new KitchenError("La foto solo se adjunta al entregar.", 400);
  const photo = await prepareDeliveryPhoto(input.deliveryPhoto);
  const db = adminDb();
  return db.runTransaction(async tx => {
    const ref = db.doc(`orders/${input.orderId}`), metaRef = db.doc(`kitchenOrders/${input.orderId}`);
    const [snap, metaSnap, noteSnap, configSnap] = await tx.getAll(ref, metaRef, db.doc(`orderNotes/${input.orderId}`), db.doc("kitchenConfig/settings"));
    if (!snap.exists) throw new KitchenError("El pedido ya no existe.", 404);
    if (input.version !== version(snap, metaSnap, noteSnap, configSnap)) throw new KitchenError("El pedido cambió en otra pantalla. Se actualizará antes de continuar.");
    const order = { ...snap.data(), id: snap.id } as Order;
    const meta = (metaSnap.data() || {}) as KitchenMeta;
    const now = Date.now();
    const view = toKitchenOrder(order, meta, kitchenConfig(configSnap.data()), String(noteSnap.data()?.note || ""), input.version, uid, role === "admin", now);
    if (view.stage === "excluded") throw new KitchenError("Este pedido está excluido de producción.");
    if (input.action === "schedule" || input.action === "confirm") {
      if (role !== "admin") throw new KitchenError("La fecha la confirma un administrador.", 403);
      if (!validKitchenDate(input.date)) throw new KitchenError("Selecciona una fecha válida.", 400);
      if (order.status !== 0) throw new KitchenError("La preparación ya comenzó. Corrige la fecha desde el panel.");
      const authorize = input.action === "confirm" && input.allowUnpaid === true && view.paymentPending;
      if (authorize && (!view.lines.length || view.lines.some(l => l.kind === "unknown" || l.units === null))) throw new KitchenError("Revisa las cantidades y clasifica los productos antes de autorizar la preparación.");
      try {
        const result = await scheduleOrder(tx, db, order, input.date, input.timeSlot, now);
        // Save the date and explicit unpaid release together, signing the final
        // schedule. No status or payment changes are implied by confirmation.
        const approvalChanged = authorize && (result.changed || meta.approvedSignature !== productionSignature(result.order));
        if (approvalChanged) tx.set(metaRef, { approvedSignature: productionSignature(result.order), approvedAt: now, approvedBy: uid }, { merge: true });
        return { ...result, changed: result.changed || approvalChanged, dateChanged: result.changed, from: order.status, to: order.status, action: input.action };
      } catch (error) {
        if (error instanceof ServiceScheduleError) throw new KitchenError(error.message, error.status);
        throw error;
      }
    }
    if (input.action === "approve") {
      if (role !== "admin") throw new KitchenError("Solo un administrador autoriza preparar sin pago.", 403);
      if (!view.confirmed || !view.lines.length || view.lines.some(l => l.kind === "unknown" || l.units === null)) throw new KitchenError("Confirma la fecha y revisa los productos antes de autorizar.");
      if (order.status !== 0 || !view.paymentPending) throw new KitchenError("Este pedido ya está en preparación o pagado.");
      tx.set(metaRef, { approvedSignature: productionSignature(order), approvedAt: now, approvedBy: uid }, { merge: true });
      return { order, from: order.status, to: order.status, action: input.action, changed: true };
    }
    // Read before the branch below writes kitchen metadata. Only apply on delivery.
    const closeLinks = await prepareManualLinkClosure(tx, order, now);
    let to: OrderStatus;
    if (input.action === "undo") {
      if (!view.canUndo || view.undoStatus === null) throw new KitchenError("Ya no se puede deshacer este cambio. Revisa el estado actual.");
      to = view.undoStatus;
      tx.set(metaRef, { lastAction: null }, { merge: true });
    } else {
      if (input.action !== "advance" && input.action !== "ready") throw new KitchenError("Acción inválida.", 400);
      if (view.stage === "review") throw new KitchenError("Revisa la fecha, el pago y los productos antes de preparar.");
      if (!view.lines.length || view.lines.some(l => l.units === null || l.kind === "unknown")) throw new KitchenError("Revisa las cantidades y clasifica todos los productos.");
      if (input.action === "ready" && order.status !== 0 && order.status !== 1) throw new KitchenError("Este pedido ya está listo o entregado. Se actualizará su estado.");
      if (order.status <= 1 && (!view.confirmed || (!view.paid && !view.approved))) throw new KitchenError("Revisa la fecha y el pago antes de marcar la preparación.");
      // Recording the start of preparation is optional. Ready is an explicit
      // destination, so a repeated tap cannot hand the order off accidentally.
      const next = input.action === "ready" ? 2 : nextStatus(order.status, order.fulfillment);
      if (next === null) throw new KitchenError("Este pedido ya está entregado.");
      if (next >= 3 && !view.paid && !(role === "admin" && input.allowUnpaid === true)) throw new KitchenError("Queda un pago pendiente. Un administrador debe autorizar la entrega.");
      to = next;
      tx.set(metaRef, { lastAction: { from: order.status, to, at: now, by: uid, signature: productionSignature(order) } }, { merge: true });
    }
    if (to === 4) closeLinks();
    tx.update(ref, { status: to, statusEditedAt: now, ...recordDeliveryPhoto(tx, order, to, now, photo) });
    queueOrderWhatsapp(tx, order, { ...order, status: to });
    if (input.action === "undo" && order.status === 3) tx.set(db.doc(`driverLocations/${order.id}`), { active: false }, { merge: true });
    return { order, from: order.status, to, action: input.action, changed: true };
  });
}

