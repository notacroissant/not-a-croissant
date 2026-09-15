import "server-only";
import { adminDb } from "./firebase/admin";
import { buildCatalog, nextStatus } from "./catalog";
import { kitchenConfig, preparationFor, productionSignature, toKitchenOrder, validKitchenDate, type KitchenData, type KitchenMeta } from "./kitchen";
import type { Order, OrderStatus } from "./types";
import type { DocumentSnapshot } from "firebase-admin/firestore";
import { bloqueoDeFecha, normalizarBloqueadas, type PedidoDelDia } from "./agenda";

const LIMIT = 1000;
export class KitchenError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}
function stamp(s: DocumentSnapshot): string { return s.updateTime ? `${s.updateTime.seconds}.${s.updateTime.nanoseconds}` : "0"; }
function version(order: DocumentSnapshot, meta: DocumentSnapshot, note: DocumentSnapshot, config: DocumentSnapshot): string { return [order, meta, note, config].map(stamp).join("|"); }

export async function loadKitchen(date: string, uid: string, role: "admin" | "kitchen"): Promise<KitchenData> {
  const db = adminDb();
  // Query by service date as well as active state: old bookings and completed
  // orders for this date cannot disappear behind a 'latest 400 orders' limit.
  const [active, preferred, confirmed, configSnap, products] = await Promise.all([
    db.collection("orders").where("status", "<", 4).limit(LIMIT + 1).get(),
    db.collection("orders").where("pickupDate", "==", date).limit(LIMIT + 1).get(),
    db.collection("orders").where("confirmedDate", "==", date).limit(LIMIT + 1).get(),
    db.doc("kitchenConfig/settings").get(), db.collection("products").get(),
  ]);
  const docs = [...new Map([...active.docs, ...preferred.docs, ...confirmed.docs].map(d => [d.id, d])).values()];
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

export type KitchenAction = "advance" | "undo" | "approve" | "schedule";
export interface KitchenChange { orderId: string; version: string; action: KitchenAction; date?: string; allowUnpaid?: boolean }
export async function changeKitchenOrder(input: KitchenChange, uid: string, role: "admin" | "kitchen") {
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
    if (input.action === "schedule") {
      if (role !== "admin") throw new KitchenError("La fecha la confirma un administrador.", 403);
      if (!validKitchenDate(input.date)) throw new KitchenError("Selecciona una fecha válida.", 400);
      if (order.status !== 0) throw new KitchenError("La preparación ya comenzó. Corrige la fecha desde el panel.");
      if (order.confirmedDate === input.date) return { order, from: order.status, to: order.status, action: input.action, changed: false };
      const dayLock = db.doc(`counters/order-day-${input.date}`);
      await tx.get(dayLock);
      const cfg = (await tx.get(db.doc("config/store"))).data() || {};
      const requested = await tx.get(db.collection("orders").where("pickupDate", "==", input.date));
      const confirmed = await tx.get(db.collection("orders").where("confirmedDate", "==", input.date));
      const otherOrders = new Map([...requested.docs, ...confirmed.docs].filter(d => d.id !== order.id).map(d => [d.id, d.data() as PedidoDelDia]));
      const blocked = bloqueoDeFecha(input.date, order.dozens || 0, { blockedDates: normalizarBloqueadas(cfg.blockedDates), maxDozensPerDay: Number(cfg.maxDozensPerDay) || 0 }, [...otherOrders.values()]);
      if (blocked) throw new KitchenError(blocked);
      tx.set(dayLock, { updatedAt: now });
      tx.update(ref, { confirmedDate: input.date, dateConfirmedAt: now });
      tx.set(metaRef, { approvedSignature: null, lastAction: null }, { merge: true });
      return { order: { ...order, confirmedDate: input.date, dateConfirmedAt: now }, from: order.status, to: order.status, action: input.action, changed: true };
    }
    if (input.action === "approve") {
      if (role !== "admin") throw new KitchenError("Solo un administrador autoriza preparar sin pago.", 403);
      if (!view.confirmed || !view.lines.length || view.lines.some(l => l.kind === "unknown" || l.units === null)) throw new KitchenError("Confirma la fecha y revisa los productos antes de autorizar.");
      if (order.status !== 0 || !view.paymentPending) throw new KitchenError("Este pedido ya está en preparación o pagado.");
      tx.set(metaRef, { approvedSignature: productionSignature(order), approvedAt: now, approvedBy: uid }, { merge: true });
      return { order, from: order.status, to: order.status, action: input.action, changed: true };
    }
    let to: OrderStatus;
    if (input.action === "undo") {
      if (!view.canUndo || view.undoStatus === null) throw new KitchenError("Ya no se puede deshacer este cambio. Revisa el estado actual.");
      to = view.undoStatus;
      tx.set(metaRef, { lastAction: null }, { merge: true });
    } else {
      if (view.stage === "review") throw new KitchenError("Revisa la fecha, el pago y los productos antes de preparar.");
      if (!view.lines.length || view.lines.some(l => l.units === null || l.kind === "unknown")) throw new KitchenError("Revisa las cantidades y clasifica todos los productos.");
      const next = nextStatus(order.status, order.fulfillment);
      if (next === null) throw new KitchenError("Este pedido ya está entregado.");
      if (next >= 3 && !view.paid && !(role === "admin" && input.allowUnpaid === true)) throw new KitchenError("Queda un pago pendiente. Un administrador debe autorizar la entrega.");
      to = next;
      tx.set(metaRef, { lastAction: { from: order.status, to, at: now, by: uid, signature: productionSignature(order) } }, { merge: true });
    }
    tx.update(ref, { status: to, statusEditedAt: now });
    if (input.action === "undo" && order.status === 3) tx.set(db.doc(`driverLocations/${order.id}`), { active: false }, { merge: true });
    return { order, from: order.status, to, action: input.action, changed: true };
  });
}
