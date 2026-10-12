import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { adminDb } from "./firebase/admin";

export type EmailState = "queued" | "sending" | "sent" | "delivered" | "failed" | "unknown" | "disabled";
export interface EmailPayload { from: string; to: string; subject: string; html: string; text: string; reply_to?: string; headers?: Record<string, string> }
export interface EmailRow { id: string; orderId: string | null; to: string; subject: string; status: EmailState; createdAt: number; updatedAt: number; attempts: number; error: string | null; providerId?: string | null; checkedAt?: number; retryAllowed?: boolean; }
type Stored = Omit<EmailRow, "id"> & { payload: EmailPayload; firstAttemptAt?: number; leaseUntil?: number; mayHaveBeenSent?: boolean; };
const ACCEPTED = new Set(["sent", "delivered"]);
export const namedEmailId = (orderId: string | undefined, dedupeKey: string) => createHash("sha256").update(JSON.stringify([orderId ?? null, { event: dedupeKey }])).digest("hex");

export async function sendTrackedEmail(payload: EmailPayload, meta: { orderId?: string; disabled?: boolean; dedupeKey?: string } = {}): Promise<boolean> {
  // A named order event keeps the original stored payload across deploys and
  // regenerated recovery tokens. Existing callers keep content-based deduping.
  const id = meta.dedupeKey ? namedEmailId(meta.orderId, meta.dedupeKey) : meta.orderId ? createHash("sha256").update(JSON.stringify([meta.orderId, payload])).digest("hex") : randomUUID();
  const ref = adminDb().doc(`emailDeliveries/${id}`);
  try {
    await adminDb().runTransaction(async tx => {
      if ((await tx.get(ref)).exists) return;
      const now = Date.now();
      tx.create(ref, { orderId: meta.orderId ?? null, to: payload.to, subject: payload.subject, payload, status: meta.disabled ? "disabled" : "queued", createdAt: now, updatedAt: now, attempts: 0, error: meta.disabled ? "Este correo está desactivado en Ajustes." : null });
    });
    return meta.disabled ? false : await dispatchEmail(id);
  } catch (e) { console.error("[email] could not record delivery", e); return false; }
}

/** Durable lease + the same Resend idempotency key make concurrent retries safe. */
export async function dispatchEmail(id: string): Promise<boolean> {
  const ref = adminDb().doc(`emailDeliveries/${id}`), now = Date.now();
  const attempt = randomUUID();
  const record = await adminDb().runTransaction(async tx => {
    const snap = await tx.get(ref), data = snap.data() as Stored | undefined;
    if (!data || (data.providerId && data.status === "failed") || ACCEPTED.has(data.status) || data.status === "disabled" || (data.leaseUntil ?? 0) > now) return null;
    // Resend keeps idempotency keys for 24 hours. After an uncertain response,
    // require checking the provider instead of risking a duplicate after expiry.
    if ((data.mayHaveBeenSent || ["unknown", "sending"].includes(data.status)) && data.firstAttemptAt && now - data.firstAttemptAt > 23 * 3_600_000) return null;
    tx.update(ref, { status: "sending", leaseUntil: now + 60_000, attempt, updatedAt: now, firstAttemptAt: data.firstAttemptAt ?? now, attempts: data.attempts + 1, error: null });
    return data;
  });
  if (!record) return ACCEPTED.has((await ref.get()).data()?.status);
  let status: EmailState = "failed", error: string | null = null, providerId: string | null = null;
  const key = process.env.RESEND_API_KEY;
  if (!key || !record.payload.from || !record.payload.to) error = "Falta configurar el remitente o el servicio de correo.";
  else try {
    const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `nac-${id}` }, body: JSON.stringify(record.payload), signal: AbortSignal.timeout(15_000) });
    const data = await response.json().catch(() => ({}));
    if (response.ok && typeof data.id === "string") { status = "sent"; providerId = data.id; }
    else { status = response.status >= 500 || response.ok ? "unknown" : "failed"; error = `El servicio de correo no confirmó el envío (${response.status}).`; }
  } catch { status = "unknown"; error = "La conexión se interrumpió; todavía no sabemos si el proveedor aceptó el correo."; }
  await adminDb().runTransaction(async tx => {
    const current = (await tx.get(ref)).data();
    if (current?.attempt !== attempt) return;
    tx.update(ref, { status, error, providerId, mayHaveBeenSent: !!record.mayHaveBeenSent || ["unknown", "sending"].includes(record.status) || status === "unknown", updatedAt: Date.now(), leaseUntil: 0 });
  });
  return status === "sent";
}

/** Provider acceptance is different from inbox delivery. A send-only API key may not permit this read. */
export async function refreshEmailStatus(id: string) {
  const ref = adminDb().doc(`emailDeliveries/${id}`), record = (await ref.get()).data();
  if (!record?.providerId || !process.env.RESEND_API_KEY || (record.checkedAt ?? 0) > Date.now() - 60_000) return;
  try {
    const response = await fetch(`https://api.resend.com/emails/${encodeURIComponent(record.providerId)}`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return;
    const data = await response.json();
    const event = data.last_event;
    const status: EmailState = ["delivered", "opened", "clicked"].includes(event) ? "delivered" : ["bounced", "complained", "failed"].includes(event) ? "failed" : "sent";
    await ref.update({ status, checkedAt: Date.now(), error: status === "failed" ? "El proveedor informó de un fallo de entrega. Revisa la dirección antes de reenviar." : null });
  } catch { /* Keep the last known status, never invent delivery. */ }
}

export async function emailRows(orderId?: string): Promise<EmailRow[]> {
  const col = adminDb().collection("emailDeliveries");
  const snap = await (orderId ? col.where("orderId", "==", orderId) : col.orderBy("createdAt", "desc").limit(60)).get();
  return snap.docs.map(d => { const r = d.data() as Stored; return { id: d.id, orderId: r.orderId, to: r.to, subject: r.subject, status: r.status, createdAt: r.createdAt, updatedAt: r.updatedAt, attempts: r.attempts, error: r.error, providerId: r.providerId ?? null, retryAllowed: !r.providerId && !(r.mayHaveBeenSent && r.firstAttemptAt && Date.now() - r.firstAttemptAt >= 23 * 3_600_000) && (["queued", "failed"].includes(r.status) || (["unknown", "sending"].includes(r.status) && (!r.firstAttemptAt || Date.now() - r.firstAttemptAt < 23 * 3_600_000))) }; }).sort((a, b) => b.createdAt - a.createdAt);
}

