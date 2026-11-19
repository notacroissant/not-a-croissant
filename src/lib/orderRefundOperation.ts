import "server-only";
import type Stripe from "stripe";
import { adminDb } from "./firebase/admin";
import { stripe } from "./stripe";
import { chargedCentsOf } from "./orderEdit";
import { refundPaymentFor, sameRefundPayment } from "./orderRefundPayment";
import { restoreOrderStockInTransaction } from "./stock";
import type { Order, OrderRefundOperation } from "./types";
import { prepareManualLinkClosure } from "./manualLinkLifecycle";

// Stripe may prune idempotency keys after 24h. Leave a margin and never issue a
// fresh refund for an older operation whose response was not recorded.
export const REFUND_RETRY_WINDOW_MS = 23 * 60 * 60 * 1000;
const REQUEST = { timeout: 10_000, maxNetworkRetries: 0 };
const STALE = "El saldo del pedido cambió. Actualiza el pedido antes de iniciar otra devolución.";
const CHECK = "Hay una devolución pendiente de comprobar. Reanuda la misma acción e importe; no inicies otra devolución en Stripe.";
type Failure = { ok: false; status: number; error: string; pending?: boolean };
type Prepared = { ok: true; order: Order; operation: OrderRefundOperation; completed: boolean };
type Result = Failure | { ok: true; order: Order; operation: OrderRefundOperation; applied: boolean };
type RefundRequest = { kind: OrderRefundOperation["kind"]; expectedRefundedCents: number; amountCents?: number; cancellationReason?: string };
const fail = (error: string, status = 409, pending = false): Failure => ({ ok: false, status, error, ...(pending ? { pending: true } : {}) });
const refunded = (order: Order) => Math.max(0, Math.floor(Number(order.refundedCents) || 0));

function matchingRequest(operation: OrderRefundOperation, request: RefundRequest) {
  return operation.kind === request.kind && operation.refundedBeforeCents === request.expectedRefundedCents &&
    operation.requestAmountCents === (request.amountCents ?? null);
}

/** Repeating a completed partial with the old observed balance is a replay,
 * while a new partial must be based on the newly displayed balance. */
function previousOperation(order: Order, request: RefundRequest): Prepared | Failure | null {
  const operation = order.refundOperation;
  if (!operation) return null;
  if (matchingRequest(operation, request)) {
    if (operation.status === "completed") return { ok: true, order, operation, completed: true };
    if (refunded(order) !== operation.refundedBeforeCents || order.cancelledAt) return fail(CHECK, 409, true);
    return { ok: true, order, operation, completed: false };
  }
  if (operation.status !== "completed") {
    const action = operation.kind === "cancel" ? "cancelación" : `devolución de $${(operation.amountCents / 100).toFixed(2)}`;
    return fail(`Hay una ${action} pendiente. Termina esa misma acción antes de iniciar otra devolución o cancelar.`, 409, true);
  }
  return null;
}

async function prepare(order: Order, request: RefundRequest): Promise<Prepared | Failure> {
  const previous = previousOperation(order, request);
  if (previous && !previous.ok) return previous;
  if (!previous && refunded(order) !== request.expectedRefundedCents) return fail(STALE);
  // An existing operation already records the verified charge. Retrying it
  // must use its original parameters, even after an uncertain Stripe response.
  const payment = previous ? null : await refundPaymentFor(order);
  if (payment?.source === "unknown") return fail(payment.error);
  const ref = adminDb().doc(`orders/${order.id}`);
  return adminDb().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return fail("Pedido no encontrado", 404);
    const current = { ...snap.data(), id: snap.id } as Order;
    const existing = previousOperation(current, request);
    if (existing) {
      // Older pending cancellations may predate reasons. Reserve one before
      // retrying Stripe, and never replace an explanation already reserved.
      if (existing.ok && !existing.completed && request.kind === "cancel" &&
        !existing.operation.cancellationReason && request.cancellationReason) {
        const operation = { ...existing.operation, cancellationReason: request.cancellationReason };
        tx.update(ref, { refundOperation: operation });
        return { ...existing, operation };
      }
      return existing;
    }
    if (!payment || !sameRefundPayment(order, current) || current.paymentStatus !== "paid" ||
      current.cancelledAt || refunded(current) !== request.expectedRefundedCents) return fail(STALE);
    const charged = chargedCentsOf(current);
    const remaining = Math.max(0, charged - refunded(current));
    if (request.kind === "refund" && remaining <= 0) return fail("El pedido ya no tiene saldo pendiente de reembolso.");
    const amount = request.kind === "cancel" ? remaining : Math.min(request.amountCents ?? remaining, remaining);
    const sequence = Math.max(0, Math.floor(Number(current.refundAttemptSequence) || 0)) + 1;
    const operation: OrderRefundOperation = {
      id: String(sequence), kind: request.kind, source: payment.source, paymentIntentId: payment.paymentIntentId,
      stripeKey: `order-resolution-${order.id}-${sequence}`,
      amountCents: amount, requestAmountCents: request.amountCents ?? null,
      refundedBeforeCents: refunded(current), chargedCents: charged, createdAt: Date.now(), status: "pending",
      ...(request.kind === "cancel" && request.cancellationReason ? { cancellationReason: request.cancellationReason } : {}),
    };
    tx.update(ref, { refundAttemptSequence: sequence, refundOperation: operation, chargedCents: charged });
    return { ok: true, order: current, operation, completed: false };
  });
}

async function recordOperation(orderId: string, operation: OrderRefundOperation, patch: Partial<OrderRefundOperation>) {
  const ref = adminDb().doc(`orders/${orderId}`);
  await adminDb().runTransaction(async tx => {
    const snap = await tx.get(ref);
    const current = snap.data()?.refundOperation as OrderRefundOperation | undefined;
    if (current?.id === operation.id && current.status !== "completed") tx.update(ref, { refundOperation: { ...current, ...patch } });
  });
}

function matchingRefund(refund: Stripe.Refund, operation: OrderRefundOperation) {
  const intent = typeof refund.payment_intent === "string" ? refund.payment_intent : refund.payment_intent?.id;
  return !!refund.id && refund.amount === operation.amountCents && refund.currency === "usd" && intent === operation.paymentIntentId;
}

async function finish(orderId: string, operation: OrderRefundOperation, stripeRefundId: string | null): Promise<Result> {
  const ref = adminDb().doc(`orders/${orderId}`);
  return adminDb().runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists) return fail("No se pudo cerrar la devolución. Conserva su referencia y revisa el pedido.", 409, true);
    const current = { ...snap.data(), id: snap.id } as Order;
    const active = current.refundOperation;
    // A later sequence can only be reserved after this one was finalized.
    if (active && Number(active.id) > Number(operation.id)) return { ok: true, order: current, operation, applied: false };
    if (active?.id !== operation.id) return fail(CHECK, 409, true);
    if (active.status === "completed") return { ok: true, order: current, operation: active, applied: false };
    if (refunded(current) !== operation.refundedBeforeCents || current.cancelledAt) return fail(CHECK, 409, true);
    const now = Date.now();
    const completed: OrderRefundOperation = { ...active, status: "completed", stripeRefundId, completedAt: now, error: null };
    const total = operation.refundedBeforeCents + operation.amountCents;
    const closeLinks = operation.kind === "cancel" || total >= operation.chargedCents
      ? await prepareManualLinkClosure(tx, current, now) : () => {};
    const patch = {
      refundedCents: total,
      paymentStatus: total >= operation.chargedCents ? "refunded" as const : "paid" as const,
      refundOperation: completed,
      ...(operation.kind === "cancel" ? { cancelledAt: now, stockReturnedAt: now } : {}),
      ...(operation.kind === "cancel" && active.cancellationReason ? { cancellationReason: active.cancellationReason } : {}),
    };
    // The cancellation, balance and inventory commit together. No eligibility
    // check after a successful refund is allowed to leave its order active.
    if (operation.kind === "cancel") await restoreOrderStockInTransaction(tx, current);
    closeLinks();
    tx.update(ref, patch);
    return { ok: true, order: { ...current, ...patch }, operation: completed, applied: true };
  });
}

/** The only paid-order refund path. No remote calls run inside a transaction. */
export async function settleOrderRefund(order: Order, request: RefundRequest): Promise<Result> {
  const prepared = await prepare(order, request);
  if (!prepared.ok) return prepared;
  const operation = prepared.operation;
  if (prepared.completed) return { ok: true, order: prepared.order, operation, applied: false };
  let refundId = operation.stripeRefundId ?? null;
  if (operation.source === "stripe" && operation.amountCents > 0) {
    if (!refundId && Date.now() - operation.createdAt >= REFUND_RETRY_WINDOW_MS) {
      const error = "Esta devolución necesita revisión en Stripe: venció la ventana de reintento seguro y no hay una respuesta guardada. No se emitirá una nueva devolución automáticamente.";
      await recordOperation(order.id, operation, { status: "review", error });
      return fail(error, 409, true);
    }
    try {
      const result = refundId
        ? await stripe.refunds.retrieve(refundId, {}, REQUEST)
        : await stripe.refunds.create(
          { payment_intent: operation.paymentIntentId!, amount: operation.amountCents },
          { ...REQUEST, idempotencyKey: operation.stripeKey },
        );
      if (!matchingRefund(result, operation)) {
        const error = "La respuesta de Stripe no coincide con esta devolución. Revisa el pago antes de continuar; no se ha cerrado el pedido.";
        await recordOperation(order.id, operation, { status: "review", error });
        return fail(error, 409, true);
      }
      refundId = result.id;
      // Persist the known refund ID, so later checks are safe even after the
      // idempotency retention window and a database-finalization interruption.
      await recordOperation(order.id, operation, { stripeRefundId: refundId, error: null });
      if (result.status !== "succeeded") {
        const error = result.status === "failed" || result.status === "canceled"
          ? "Stripe no completó esta devolución. Revisa su referencia en Stripe antes de iniciar otra; el pedido sigue pendiente de cerrar."
          : "Stripe todavía está procesando la devolución. Repite la misma acción para comprobarla; no se emitirá otra devolución.";
        await recordOperation(order.id, operation, { status: "review", error });
        return fail(error, 409, true);
      }
    } catch (error) {
      console.error("[refund] unresolved Stripe operation", order.id, operation.id, error);
      // A timeout can occur AFTER money moved. Keep the reservation and key;
      // rolling it back and generating a new key can refund the same money twice.
      await recordOperation(order.id, operation, { error: CHECK }).catch(() => {});
      return fail(CHECK, 502, true);
    }
  }
  try { return await finish(order.id, operation, refundId); }
  catch (error) {
    console.error("[refund] finalization pending", order.id, operation.id, error);
    return fail("La devolución necesita terminar de guardarse. Repite la misma acción; se conservará su referencia y no se devolverá el dinero dos veces.", 502, true);
  }
}

