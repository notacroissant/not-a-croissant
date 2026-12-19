import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { siteBaseUrl } from "./site";
import type { Order } from "./types";
import { activeManualGrant, manualLinkGrants, manualGrantDeadline, manualOrderClosed, MANUAL_LINK_RETENTION_MS, type ManualLinkGrant } from "./manualLinkPolicy";
export { customerOrderSummary as manualOrderPublicSummary } from "./customerOrderSummary";

const ORDER_ID = /^[A-Za-z0-9_-]{1,128}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;
export class ManualLinkError extends Error {
  constructor(message: string, public status = 403, public code = "MANUAL_LINK_ERROR") { super(message); }
}
export const manualOrderId = (id: unknown) => typeof id === "string" && ORDER_ID.test(id);
function digest(token: string) { return createHash("sha256").update(token).digest("hex"); }
export function safeManualOrderLinkOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).origin === new URL(req.url).origin && new URL(origin).protocol === "https:"; }
  catch { return false; }
}

/** Issuing a view link does not reopen a cancelled/refunded order or permit writes. */
export async function issueManualOrderLink(orderId: string, replaceExisting = false, deliveryRecipient?: string) {
  if (!manualOrderId(orderId)) throw new ManualLinkError("Pedido inválido", 400);
  const db = adminDb(), now = Date.now();
  const secret = randomBytes(32).toString("base64url");
  const expiresAt = await db.runTransaction(async tx => {
    const order = (await tx.get(db.doc(`orders/${orderId}`))).data() as Order | undefined;
    const ref = db.doc(`manualOrderLinks/${orderId}`), old = (await tx.get(ref)).data();
    if (!order || order.userId !== "manual" || order.source !== "manual") throw new ManualLinkError("Este enlace requiere un pedido manual.", 409);
    if (deliveryRecipient !== undefined && (order.status !== 4 || order.cancelledAt || !order.deliveryPhotoAt ||
      !deliveryRecipient || order.customerEmail?.toLowerCase() !== deliveryRecipient.toLowerCase())) throw new ManualLinkError("Entrega no disponible.");
    const previousGrants: ManualLinkGrant[] = replaceExisting ? [] : manualLinkGrants(old)
      .map(g => ({ hash: g.hash, createdAt: g.createdAt ?? now, expiresAt: manualGrantDeadline(g, order), ...(g.lifecycle ? { lifecycle: true } : {}) }))
      .filter(g => g.expiresAt === null || g.expiresAt > now);
    // Never evict a customer's still-valid link just to make room for another.
    if (previousGrants.length >= 50) throw new ManualLinkError("Hay demasiados enlaces activos. Revoca los anteriores explícitamente antes de crear otro.", 409, "LINK_LIMIT");
    const deadline = manualOrderClosed(order) ? now + MANUAL_LINK_RETENTION_MS : null;
    tx.set(ref, { hash: digest(secret), expiresAt: deadline, createdAt: now, lifecycle: true, previousGrants });
    return deadline;
  });
  return { url: `${siteBaseUrl()}/complete-order#${orderId}.${secret}`, expiresAt };
}

/** Closed orders remain readable with their valid link. Mutations retain the
 * default closed-order guard; receipt attachment rechecks inside its transaction. */
export async function manualOrderFromLink(id: unknown, token: unknown, readOnly = false) {
  if (!manualOrderId(id) || typeof token !== "string" || !SECRET.test(token)) throw new ManualLinkError("Enlace no válido o caducado.");
  const db = adminDb();
  const [linkSnap, orderSnap] = await Promise.all([db.doc(`manualOrderLinks/${id}`).get(), db.doc(`orders/${id}`).get()]);
  const link = linkSnap.data(), order = orderSnap.data() as Order | undefined;
  const actual = digest(token);
  const grant = manualLinkGrants(link).find(g => timingSafeEqual(Buffer.from(g.hash), Buffer.from(actual)));
  const want = grant?.hash;
  if (typeof want !== "string" || !/^[a-f0-9]{64}$/.test(want) || !timingSafeEqual(Buffer.from(want), Buffer.from(actual)) ||
    !order || order.source !== "manual" || order.userId !== "manual" ||
    !activeManualGrant(link, actual, order) ||
    !readOnly && (order.cancelledAt || order.paymentStatus === "refunded")) throw new ManualLinkError("Enlace no válido o caducado.");
  return { order: { ...order, id: id as string }, link: grant! };
}
