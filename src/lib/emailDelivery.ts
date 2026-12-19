import "server-only";
import { reserveCommercialDelivery, type CartConsent } from "./cartReminderServer";
import { createHash, randomUUID } from "node:crypto";
import { adminDb } from "./firebase/admin";
import { isNewsletterEligible, isNewsletterConfirmationEligible, isNewsletterWelcomeEligible, suppressNewsletterRecipient } from "./newsletterServer";
import { updateCampaignRecipient } from "./emailCampaignMetrics";
import { emailRetryAllowed as canRetry } from "./emailDeliveryPolicy";

export type EmailState = "queued" | "sending" | "sent" | "delivered" | "failed" | "unknown" | "disabled" | "suppressed";
export interface EmailPayload { from: string; to: string; subject: string; html: string; text: string; reply_to?: string; headers?: Record<string, string> }
export interface EmailMeta {
  orderId?: string; disabled?: boolean; dedupeKey?: string;
  newsletter?: { kind: "confirmation" | "marketing"; confirmationId?: string; cart?: CartConsent };
  campaignId?: string; recipientId?: string;
}
export interface EmailRow {
  id: string; orderId: string | null; to: string; subject: string; status: EmailState;
  createdAt: number; updatedAt: number; attempts: number; error: string | null;
  providerId?: string | null; checkedAt?: number; retryAllowed?: boolean;
  campaignId?: string; sentAt?: number | null; deliveredAt?: number | null;
  openedAt?: number | null; clickedAt?: number | null; bouncedAt?: number | null;
}
export type StoredEmail = Omit<EmailRow, "id"> & {
  payload: EmailPayload; firstAttemptAt?: number; leaseUntil?: number; mayHaveBeenSent?: boolean;
  newsletter?: EmailMeta["newsletter"]; recipientId?: string; attempt?: string;
  nextAttemptAt?: number; automaticRetry?: boolean; permanentFailure?: boolean;
  complainedAt?: number | null; failedAt?: number | null; nextCheckAt?: number; lastEvent?: string;
};
const ACCEPTED = new Set(["sent", "delivered"]);
export const namedEmailId = (orderId: string | undefined, dedupeKey: string) => createHash("sha256").update(JSON.stringify([orderId ?? null, { event: dedupeKey }])).digest("hex");

async function newsletterAllowed(data: StoredEmail) {
  if (data.newsletter?.kind === "confirmation") return !!data.newsletter.confirmationId && await isNewsletterConfirmationEligible(data.to, data.newsletter.confirmationId);
  if (data.newsletter?.kind === "marketing" && data.newsletter.confirmationId) return isNewsletterWelcomeEligible(data.to, data.newsletter.confirmationId);
  if (data.newsletter?.kind === "marketing" || data.payload.headers?.["List-Unsubscribe"]) return isNewsletterEligible(data.to);
  return true;
}
async function syncCampaign(data: StoredEmail) {
  if (!data.campaignId || !data.recipientId) return;
  await updateCampaignRecipient(data.campaignId, data.recipientId, {
    status: data.status, attempts: data.attempts, error: data.error, providerId: data.providerId ?? null,
    sentAt: data.sentAt ?? null, deliveredAt: data.deliveredAt ?? null,
    openedAt: data.openedAt ?? null, clickedAt: data.clickedAt ?? null, bouncedAt: data.bouncedAt ?? null,
    retryPending: !!data.automaticRetry && canRetry(data),
  });
}

export async function sendTrackedEmail(payload: EmailPayload, meta: EmailMeta = {}): Promise<boolean> {
  const id = meta.dedupeKey ? namedEmailId(meta.orderId, meta.dedupeKey) : meta.orderId ? createHash("sha256").update(JSON.stringify([meta.orderId, payload])).digest("hex") : randomUUID();
  const ref = adminDb().doc(`emailDeliveries/${id}`);
  try {
    await adminDb().runTransaction(async tx => {
      if ((await tx.get(ref)).exists) return;
      const now = Date.now();
      tx.create(ref, {
        orderId: meta.orderId ?? null, to: payload.to, subject: payload.subject, payload,
        status: meta.disabled ? "disabled" : "queued", createdAt: now, updatedAt: now, attempts: 0,
        error: meta.disabled ? "Este correo está desactivado en Ajustes." : null,
        ...(meta.newsletter ? { newsletter: meta.newsletter, automaticRetry: !meta.disabled, nextAttemptAt: now, standaloneDueAt: !meta.campaignId && !meta.disabled ? now : 0 } : {}),
        ...(meta.campaignId && meta.recipientId ? { campaignId: meta.campaignId, recipientId: meta.recipientId } : {}),
      });
    });
    return meta.disabled ? false : await dispatchEmail(id);
  } catch { console.error("[email] could not record or dispatch delivery"); return false; }
}

/** Durable lease and stable provider key; campaign status is checked on every attempt. */
export async function dispatchEmail(id: string): Promise<boolean> {
  const db = adminDb(), ref = db.doc(`emailDeliveries/${id}`), now = Date.now(), attempt = randomUUID();
  const record = await db.runTransaction(async tx => {
    const data = (await tx.get(ref)).data() as StoredEmail | undefined;
    if (!data) return null;
    if (!canRetry(data, now)) {
      if (data.automaticRetry) tx.update(ref, { automaticRetry: false, standaloneDueAt: 0, ...(data.status === "unknown" || data.status === "sending" ? { status: "unknown", error: "El envío necesita revisión: venció el plazo seguro para reintentarlo sin duplicados." } : {}) });
      return null;
    }
    if ((data.leaseUntil ?? 0) > now || (data.nextAttemptAt ?? 0) > now) return null;
    if (data.campaignId) {
      const campaign = (await tx.get(db.doc(`emailCampaigns/${data.campaignId}`))).data();
      if (campaign?.status !== "sending" || !campaign.buildComplete) return null;
    }
    tx.update(ref, { status: "sending", leaseUntil: now + 60_000, attempt, updatedAt: now, firstAttemptAt: data.firstAttemptAt ?? now, attempts: data.attempts + 1, error: null });
    return data;
  });
  if (!record) {
    const current = (await ref.get()).data() as StoredEmail | undefined;
    if (current) await syncCampaign(current);
    return !!current && ACCEPTED.has(current.status);
  }
  let status: EmailState = "failed", error: string | null = null, providerId: string | null = null, permanentFailure = false, retryAfter = 0;
  const key = process.env.RESEND_API_KEY;
  try {
    const cart = record.newsletter?.cart;
    const commercial = record.newsletter?.kind === "marketing" || !!record.campaignId;
    if (!cart && !(await newsletterAllowed(record))) {
      status = "suppressed"; permanentFailure = true; error = "No se envió: la suscripción ya no permite este correo.";
    } else if (cart && (!commercial || !record.payload.headers?.["List-Unsubscribe"])) {
      status = "suppressed"; permanentFailure = true; error = "El aviso no incluye una baja válida.";
    } else if (!key || !record.payload.from || !record.payload.to) {
      error = "Falta configurar el remitente o el servicio de correo.";
    } else if (commercial && !await reserveCommercialDelivery(record.to, id, cart)) {
      status = "suppressed"; permanentFailure = true;
      error = "Aviso omitido por preferencias, pedido posterior o límite de un correo comercial en 30 días.";
    } else {
      const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", "Idempotency-Key": `nac-${id}` }, body: JSON.stringify(record.payload), signal: AbortSignal.timeout(15_000) });
      const result = await response.json().catch(() => ({}));
      if (response.ok && typeof result.id === "string") { status = "sent"; providerId = result.id; }
      else {
        status = response.status >= 500 || response.ok ? "unknown" : "failed";
        permanentFailure = response.status >= 400 && response.status < 500 && ![408, 409, 425, 429].includes(response.status);
        error = `El servicio de correo no confirmó el envío (${response.status}).`;
        const providerDelay = Number(response.headers.get("retry-after"));
        retryAfter = Number.isFinite(providerDelay) ? Math.max(0, Math.min(providerDelay * 1000, 86_400_000)) : 0;
        if (result.name === "daily_quota_exceeded") retryAfter = 86_400_000 - Date.now() % 86_400_000 + 60_000;
        if (result.name === "monthly_quota_exceeded") { permanentFailure = true; error = "Se alcanzó el límite mensual del servicio de correo. Revisa el servicio antes de continuar."; }
      }
    }
  } catch {
    status = "unknown"; error = "No se pudo confirmar el envío. El sistema conserva el mismo intento para evitar duplicados.";
  }
  await db.runTransaction(async tx => {
    const current = (await tx.get(ref)).data() as StoredEmail | undefined;
    if (current?.attempt !== attempt) return;
    const finalStatus = current.bouncedAt || current.complainedAt || current.failedAt ? "failed" : current.deliveredAt ? "delivered" : status;
    const automatic = !record.newsletter?.cart && !!record.automaticRetry && !permanentFailure && !["sent", "delivered", "suppressed"].includes(finalStatus) && record.attempts < 7;
    tx.update(ref, {
      status: finalStatus, error: finalStatus === "delivered" ? null : error,
      providerId: providerId ?? current.providerId ?? null, permanentFailure,
      mayHaveBeenSent: !!record.mayHaveBeenSent || ["unknown", "sending"].includes(record.status) || status === "unknown",
      updatedAt: Date.now(), leaseUntil: 0, automaticRetry: automatic,
      nextAttemptAt: automatic ? Date.now() + Math.max(retryAfter, Math.min(30_000 * 2 ** record.attempts, 3_600_000)) : 0,
      standaloneDueAt: automatic && !record.campaignId ? Date.now() + Math.max(retryAfter, Math.min(30_000 * 2 ** record.attempts, 3_600_000)) : 0,
      ...(providerId ? { sentAt: current.sentAt ?? Date.now(), nextCheckAt: Date.now() + 60_000 } : {}),
    });
  });
  const saved = (await ref.get()).data() as StoredEmail;
  await syncCampaign(saved);
  return ACCEPTED.has(saved.status);
}

/** Duplicate and out-of-order observations cannot erase delivery or a permanent failure. */
export async function applyEmailProviderEvent(id: string, event: string, at = Date.now(), expectedProviderId?: string) {
  const db = adminDb(), ref = db.doc(`emailDeliveries/${id}`);
  const known = new Set(["sent", "delivered", "opened", "clicked", "bounced", "complained", "failed", "suppressed", "delivery_delayed"]);
  if (!known.has(event)) return false;
  const saved = await db.runTransaction(async tx => {
    const record = (await tx.get(ref)).data() as StoredEmail | undefined;
    if (!record || (expectedProviderId && record.providerId !== expectedProviderId)) return null;
    const patch: Partial<StoredEmail> = { lastEvent: event, checkedAt: Date.now(), updatedAt: Date.now(), nextCheckAt: Date.now() + 15 * 60_000 };
    const first = (previous?: number | null) => previous ? Math.min(previous, at) : at;
    if (["sent", "delivered", "opened", "clicked", "bounced", "complained"].includes(event)) patch.sentAt = first(record.sentAt);
    if (["delivered", "opened", "clicked"].includes(event)) patch.deliveredAt = first(record.deliveredAt);
    if (event === "opened") patch.openedAt = first(record.openedAt);
    if (event === "clicked") patch.clickedAt = first(record.clickedAt);
    if (event === "bounced") patch.bouncedAt = first(record.bouncedAt);
    if (event === "complained") patch.complainedAt = first(record.complainedAt);
    if (["failed", "suppressed"].includes(event)) patch.failedAt = first(record.failedAt);
    const combined = { ...record, ...patch };
    patch.status = combined.bouncedAt || combined.complainedAt || combined.failedAt ? "failed" : combined.deliveredAt ? "delivered" : "sent";
    patch.error = patch.status === "failed" ? "El proveedor informó de un fallo de entrega. No se volverá a enviar automáticamente." : null;
    if (patch.status === "failed") { patch.permanentFailure = true; patch.nextCheckAt = 0; }
    patch.automaticRetry = false;
    tx.update(ref, patch);
    return { ...record, ...patch } as StoredEmail;
  });
  if (!saved) return false;
  if (event === "bounced" || event === "complained") await suppressNewsletterRecipient(saved.to, event, `${saved.providerId}:${event}`);
  await syncCampaign(saved);
  return true;
}

export async function refreshEmailStatus(id: string) {
  const db = adminDb(), ref = db.doc(`emailDeliveries/${id}`), record = (await ref.get()).data() as StoredEmail | undefined;
  if (!record?.providerId || !process.env.RESEND_API_KEY || (record.checkedAt ?? 0) > Date.now() - 60_000) return;
  try {
    const response = await fetch(`https://api.resend.com/emails/${encodeURIComponent(record.providerId)}`, { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, signal: AbortSignal.timeout(5_000) });
    if (!response.ok) {
      await ref.update({ checkedAt: Date.now(), nextCheckAt: Date.now() + 3_600_000 });
      if ([401, 403].includes(response.status)) await db.doc("emailSystem/status").set({ providerReadAccess: false, lastError: "El servicio permite enviar, pero no consultar entregas. Revisa los permisos de seguimiento." }, { merge: true });
      return;
    }
    const result = await response.json();
    if (typeof result.last_event === "string") await applyEmailProviderEvent(id, result.last_event.replace(/^email\./, ""));
    await db.doc("emailSystem/status").set({ providerReadAccess: true, lastError: null }, { merge: true });
  } catch { await ref.update({ checkedAt: Date.now(), nextCheckAt: Date.now() + 15 * 60_000 }); }
}

export async function emailRows(orderId?: string): Promise<EmailRow[]> {
  const col = adminDb().collection("emailDeliveries");
  const snap = await (orderId ? col.where("orderId", "==", orderId) : col.orderBy("createdAt", "desc").limit(60)).get();
  return snap.docs.map(d => { const r = d.data() as StoredEmail; return {
    id: d.id, orderId: r.orderId, to: r.to, subject: r.subject, status: r.status,
    createdAt: r.createdAt, updatedAt: r.updatedAt, attempts: r.attempts, error: r.error,
    providerId: r.providerId ?? null, retryAllowed: canRetry(r),
    ...(r.campaignId ? { campaignId: r.campaignId } : {}),
    sentAt: r.sentAt ?? null, deliveredAt: r.deliveredAt ?? null, openedAt: r.openedAt ?? null, clickedAt: r.clickedAt ?? null,
  }; }).sort((a, b) => b.createdAt - a.createdAt);
}
