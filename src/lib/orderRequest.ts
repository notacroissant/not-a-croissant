import { prepareReferralRelease } from "./referralServer";
import { preparePromotionRelease } from "./promotionUsage";
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";

const LEASE_MS = 5 * 60_000;
export type OrderRequest = { ref: FirebaseFirestore.DocumentReference; owner: string; orderId: string };
export class OrderRequestConflict extends Error {}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

/** Namespaced keys never expose another customer's order. Payload changes require a new key. */
export async function claimOrderRequest(uid: string, body: Record<string, unknown>): Promise<{ request: OrderRequest | null; response?: unknown; status?: number; busy?: boolean }> {
  if (body.requestId === undefined) return { request: null };
  if (typeof body.requestId !== "string" || !/^[A-Za-z0-9_-]{16,100}$/.test(body.requestId)) throw new OrderRequestConflict("Identificador de pedido inválido");
  const { requestId, ...submitted } = body;
  const { smsConsent: _smsConsent, smsConsentLocale: _smsConsentLocale, smsConsentVersion: _smsConsentVersion, ...legacyPayload } = submitted;
  const versioned = body.smsConsentVersion !== undefined;
  const payload = versioned ? submitted : legacyPayload;
  const key = createHash("sha256").update(`${uid}:${requestId}`).digest("hex");
  const fingerprint = createHash("sha256").update(canonical(payload)).digest("hex");
  // New consent choices are immutable within an attempt. An unchecked new
  // form may recover an old committed order, but can never add consent to it.
  const compatibleFingerprints = new Set([fingerprint]);
  if (body.whatsappConsentVersion === undefined && (!versioned || body.smsConsent === false)) {
    compatibleFingerprints.add(createHash("sha256").update(canonical(legacyPayload)).digest("hex"));
    for (const consent of [false, true]) for (const locale of ["es", "en"]) {
      compatibleFingerprints.add(createHash("sha256").update(canonical({ ...legacyPayload, smsConsent: consent, smsConsentLocale: locale })).digest("hex"));
    }
  }
  const ref = adminDb().doc(`orderRequests/${key}`);
  const request: OrderRequest = { ref, owner: randomUUID(), orderId: `checkout_${key}` };
  return adminDb().runTransaction(async tx => {
    const previous = (await tx.get(ref)).data();
    if (previous && !compatibleFingerprints.has(previous.fingerprint)) throw new OrderRequestConflict("Este intento corresponde a otro pedido. Actualiza el formulario.");
    if (previous?.response) return { request: null, response: previous.response, status: previous.status as number };
    if (previous && previous.leaseUntil > Date.now()) return { request: null, busy: true };
    // Keep any reserved coupon and order number when taking over a crashed attempt.
    tx.set(ref, { fingerprint, userId: uid, orderId: request.orderId, owner: request.owner, leaseUntil: Date.now() + LEASE_MS, updatedAt: Date.now() }, { merge: true });
    return { request };
  });
}

export async function readOrderRequest(tx: FirebaseFirestore.Transaction, request: OrderRequest) {
  const data = (await tx.get(request.ref)).data();
  if (!data || data.owner !== request.owner || data.response) throw new OrderRequestConflict("El pedido ya se está procesando. Inténtalo de nuevo en unos segundos.");
  return data;
}

export async function requestOrderNumber(request: OrderRequest | null, allocate: () => Promise<string>) {
  if (!request) return allocate();
  const prior = (await request.ref.get()).data()?.orderNum;
  if (prior) return prior as string;
  const candidate = await allocate();
  return adminDb().runTransaction(async tx => {
    const data = await readOrderRequest(tx, request);
    if (data.orderNum) return data.orderNum as string;
    tx.update(request.ref, { orderNum: candidate });
    return candidate;
  });
}

/** Commit the replay response together with stock and the order, not afterwards. */
export function completeOrderRequest(tx: FirebaseFirestore.Transaction, request: OrderRequest, response: unknown) {
  tx.update(request.ref, { response, status: 200, leaseUntil: 0, couponCode: null, updatedAt: Date.now() });
}

export async function finishOrderRequest(request: OrderRequest, response: Response) {
  const result = await response.clone().json().catch(() => ({ error: "No se pudo completar el pedido" }));
  return adminDb().runTransaction(async tx => {
    const data = (await tx.get(request.ref)).data();
    if (!data || data.owner !== request.owner || data.response) return false;
    // A resumed attempt can fail validation before reaching coupon handling.
    // Release its previous claim atomically with the terminal response.
    if (data.couponCode) {
      const applyPromotionRelease = await preparePromotionRelease(tx, { ...data, id: request.orderId });
      if (Array.isArray(data.referralClaimKeys) && data.referralClaimKeys.length) {
        const apply = await prepareReferralRelease(tx, { id: request.orderId, referralClaimKeys: data.referralClaimKeys, couponCode: data.couponCode });
        apply();
      } else {
        const couponRef = adminDb().doc(`coupons/${data.couponCode}`);
        const coupon = await tx.get(couponRef);
        if (coupon.exists) tx.update(couponRef, { usedCount: FieldValue.increment(-1) });
      }
      applyPromotionRelease();
    }
    tx.update(request.ref, { response: result, status: response.status, couponCode: null, referralClaimKeys: [], promotionClaimKeys: [], leaseUntil: 0, updatedAt: Date.now() });
    return true;
  });
}

