import "server-only";
import { createHash } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { nextOrderNum } from "./orderNum";
import { prepareFirstPayment } from "./referralServer";
import { fourWeeklyDates, prepaidAmountError, type PrepaidPlanAllocation } from "./prepaidPlan";
import { validPaymentDate } from "./paymentDate";
import { deliverySchedule, isDeliveryDate } from "./serviceSchedule";
import { auditLog, type AuditActor } from "./audit";
import { sincronizarEntregaEnSegundoPlano } from "./gcal";
import type { Order } from "./types";

export class PrepaidPlanError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export interface PrepaidAttempt { id: string; fingerprint: string; amountCents: number; paidAt: number; }
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, stable(v)]));
  return value;
}

/** Scope replay keys to the authenticated actor; never accept an arbitrary document path. */
export function prepaidAttempt(body: Record<string, unknown>, uid: string): PrepaidAttempt | null {
  if (body.prepaid === undefined) return null;
  const p = body.prepaid as Record<string, unknown> | null;
  if (!p || typeof p !== "object" || p.deliveries !== 4 || typeof p.requestId !== "string" || !/^[A-Za-z0-9_-]{16,80}$/.test(p.requestId)) throw new PrepaidPlanError("El paquete debe tener cuatro entregas y una referencia válida.");
  if (body.paid !== true) throw new PrepaidPlanError("Confirma que has recibido el pago completo de las cuatro entregas.");
  if (!["zelle", "cash"].includes(String(body.paymentMethod))) throw new PrepaidPlanError("Este paquete registra un pago recibido por Zelle o efectivo; no realiza un cobro con tarjeta.");
  if (!validPaymentDate(p.paidAt)) throw new PrepaidPlanError("Revisa la fecha del pago recibido; no puede estar en el futuro.");
  if (typeof p.amountCents !== "number" || !Number.isSafeInteger(p.amountCents) || p.amountCents <= 0) throw new PrepaidPlanError("Introduce el importe recibido en el pago único.");
  try { fourWeeklyDates(typeof body.date === "string" ? body.date : ""); }
  catch { throw new PrepaidPlanError("Selecciona una primera fecha válida."); }
  return {
    id: createHash("sha256").update(`${uid}:${p.requestId}`).digest("hex"),
    fingerprint: createHash("sha256").update(JSON.stringify(stable(body))).digest("hex"),
    amountCents: p.amountCents, paidAt: p.paidAt,
  };
}

function replay(data: FirebaseFirestore.DocumentData | undefined, attempt: PrepaidAttempt) {
  if (!data) return null;
  if (data.fingerprint !== attempt.fingerprint) throw new PrepaidPlanError("Este intento ya creó un paquete con otros datos. Abre los pedidos existentes antes de crear otro.", 409);
  return data.result as { ok: true; orderId: string; orderNum: string; planId: string; orderIds: string[] };
}
export async function prepaidReplay(attempt: PrepaidAttempt) {
  return replay((await adminDb().doc(`prepaidPlans/${attempt.id}`).get()).data(), attempt);
}

/** All four allocations, first-payment evidence and finite stock changes commit together. */
export async function createPrepaidPlan(attempt: PrepaidAttempt, first: Record<string, unknown>, firstId: string, cfg: Record<string, unknown>, actor: AuditActor) {
  const amountError = prepaidAmountError(attempt.amountCents, Number(first.totalCents));
  if (amountError) throw new PrepaidPlanError(amountError);
  const dates = fourWeeklyDates(String(first.pickupDate));
  const db = adminDb(), planRef = db.doc(`prepaidPlans/${attempt.id}`);
  const refs = [db.doc(`orders/${firstId}`), ...Array.from({ length: 3 }, () => db.collection("orders").doc())];
  const nums = [String(first.orderNum), ...await Promise.all(Array.from({ length: 3 }, () => nextOrderNum()))];
  const deliveries = refs.map((ref, i) => ({ orderId: ref.id, orderNum: nums[i], date: dates[i] }));
  const orders = refs.map((ref, i) => ({ ...first, id: ref.id, orderNum: nums[i], pickupDate: dates[i], confirmedDate: dates[i],
    deliveryException: first.fulfillment === "delivery" && !isDeliveryDate(dates[i], deliverySchedule(cfg)),
    paymentStatus: "paid", paidAt: attempt.paidAt, paidAtSource: "manual", chargedCents: first.totalCents,
    tipCents: 0, tipSource: "manual",
    prepaidPlan: { id: attempt.id, deliveryNumber: i + 1, deliveryCount: 4, paidTotalCents: attempt.amountCents,
      allocatedCents: first.totalCents, paidAt: attempt.paidAt, deliveries } as PrepaidPlanAllocation,
  } as unknown as Order));
  const result = { ok: true as const, orderId: refs[0].id, orderNum: nums[0], planId: attempt.id, orderIds: refs.map(r => r.id) };
  const committed = await db.runTransaction(async tx => {
    const existing = replay((await tx.get(planRef)).data(), attempt);
    if (existing) return { created: false, result: existing };
    // One confirmed bank payment consumes first-purchase benefits once, not four times.
    const applyFirstPayment = await prepareFirstPayment(tx, orders[0], { amountCents: orders[0].totalCents, paidAt: attempt.paidAt, source: "manual" });
    const quantities = new Map<string, number>();
    for (const item of orders[0].items) quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.qty * 4);
    const stocks = await Promise.all([...quantities].map(async ([id, qty]) => ({ snap: await tx.get(db.doc(`products/${id}`)), qty })));
    for (let i = 0; i < orders.length; i++) {
      const { id: _id, ...data } = orders[i];
      tx.create(refs[i], data);
    }
    applyFirstPayment();
    for (const { snap, qty } of stocks) if (snap.exists && typeof snap.data()?.stock === "number") tx.update(snap.ref, { stock: Math.max(0, snap.data()!.stock - qty) });
    // This is payment allocation evidence, not another ledger receipt or a recurring subscription.
    tx.create(planRef, { version: 1, fingerprint: attempt.fingerprint, result, deliveries, amountCents: attempt.amountCents,
      paidAt: attempt.paidAt, paymentMethod: first.paymentMethod, createdAt: first.createdAt, actor });
    return { created: true, result };
  });
  if (committed.created) {
    await auditLog({ action: "order.prepaid-create", actor, summary: `Creó cuatro entregas prepagadas para ${first.customerName}`,
      meta: { planId: attempt.id, orderIds: result.orderIds, amountCents: attempt.amountCents, paidAt: attempt.paidAt }, flagged: true });
    for (const order of orders) sincronizarEntregaEnSegundoPlano(order);
  }
  return committed.result;
}
