import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { siteBaseUrl } from "./site";
import type { Order } from "./types";

const DAY = 86_400_000;
const ORDER_ID = /^[A-Za-z0-9_-]{1,128}$/;
const SECRET = /^[A-Za-z0-9_-]{43}$/;
export class ManualLinkError extends Error {
  constructor(message: string, public status = 403, public code = "MANUAL_LINK_ERROR") { super(message); }
}
export const manualOrderId = (id: unknown) => typeof id === "string" && ORDER_ID.test(id);
function digest(token: string) { return createHash("sha256").update(token).digest("hex"); }

export function safeManualOrderLinkOrigin(req: Request) {
  const origin = req.headers.get("origin");
  if (!origin) return true; // Non-browser clients still need the unguessable capability.
  try { return new URL(origin).origin === new URL(req.url).origin && new URL(origin).protocol === "https:"; }
  catch { return false; }
}

/** Explicit rotation invalidates the previous link. The share UI passes false
 * unless the administrator explicitly confirms replacement. Secrets stay hashed. */
export async function issueManualOrderLink(orderId: string, replaceExisting = true) {
  if (!manualOrderId(orderId)) throw new ManualLinkError("Pedido inválido", 400);
  const db = adminDb(), now = Date.now();
  const secret = randomBytes(32).toString("base64url");
  const expiresAt = now + 14 * DAY;
  await db.runTransaction(async tx => {
    const order = (await tx.get(db.doc(`orders/${orderId}`))).data() as Order | undefined;
    const ref = db.doc(`manualOrderLinks/${orderId}`);
    const old = (await tx.get(ref)).data();
    if (!order || order.userId !== "manual" || order.source !== "manual" || order.cancelledAt || order.paymentStatus === "refunded") {
      throw new ManualLinkError("Sólo puedes enviar este enlace para un pedido manual activo.", 409);
    }
    if (!replaceExisting && typeof old?.hash === "string" && Number.isFinite(old.expiresAt) && old.expiresAt > now) {
      throw new ManualLinkError("Este pedido ya tiene un enlace privado activo. Reemplazarlo dejará de funcionar el anterior.", 409, "LINK_EXISTS");
    }
    tx.set(ref, { hash: digest(secret), expiresAt, createdAt: now });
  });
  return { url: `${siteBaseUrl()}/complete-order#${orderId}.${secret}`, expiresAt };
}

/** Possession of the unexpired link only grants access to this manual order. */
export async function manualOrderFromLink(id: unknown, token: unknown) {
  if (!manualOrderId(id) || typeof token !== "string" || !SECRET.test(token)) throw new ManualLinkError("Enlace no válido o caducado.");
  const db = adminDb();
  const [linkSnap, orderSnap] = await Promise.all([
    db.doc(`manualOrderLinks/${id}`).get(), db.doc(`orders/${id}`).get(),
  ]);
  const link = linkSnap.data(), order = orderSnap.data() as Order | undefined;
  const want = link?.hash;
  const actual = digest(token);
  if (typeof want !== "string" || want.length !== 64 ||
    !timingSafeEqual(Buffer.from(want), Buffer.from(actual)) ||
    !Number.isFinite(link?.expiresAt) || link!.expiresAt < Date.now() ||
    !order || order.source !== "manual" || order.userId !== "manual" ||
    order.cancelledAt || order.paymentStatus === "refunded") throw new ManualLinkError("Enlace no válido o caducado.");
  return { order: { ...order, id: id as string }, link: link! };
}

export function manualOrderPublicSummary(order: Order) {
  return {
    orderNum: order.orderNum,
    customerName: order.customerName ?? "",
    customerEmail: order.customerEmail ?? "",
    customerPhone: order.customerPhone ?? "",
    fulfillment: order.fulfillment,
    date: order.confirmedDate || order.pickupDate,
    totalCents: order.totalCents,
    items: (order.items ?? []).map(it => ({ name: it.name, qty: it.qty, lineTotalCents: it.lineTotalCents })),
    paymentMethod: order.paymentMethod,
    canUploadProof: order.paymentMethod === "zelle" && order.paymentStatus === "pending" &&
      !order.zelleProofUrl && !order.cancelledAt,
    proofReceived: Boolean(order.zelleProofUrl),
    address: order.manualCustomerAddressPending ?? order.address ?? null,
    detailsReceived: Boolean(order.manualCustomerDetailsAt),
  };
}
