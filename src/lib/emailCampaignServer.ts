import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { AggregateField, FieldPath, FieldValue } from "firebase-admin/firestore";
import { adminDb } from "./firebase/admin";
import type { AuditActor } from "./audit";
import { announcementEmail, cartReminderEmail, newsletterWelcomeEmail, sendEmail } from "./email";
import { processCartReminders } from "./cartReminderServer";
import { dispatchEmail, namedEmailId, refreshEmailStatus, type StoredEmail } from "./emailDelivery";
import { unsubscribeUrl } from "./unsubscribe";
import { isActiveSubscriber, newsletterConfirmationEmail } from "./newsletter";
import { recoverNewsletterLifecycle } from "./newsletterServer";
import { applyCampaignUnsubscribes, updateCampaignRecipient } from "./emailCampaignMetrics";
import { processEmailProviderEvents } from "./emailProviderWebhook";
import {
  campaignScheduledTime, emptyCampaignStats, normalizeCampaignContent, validCampaignId, validateCampaignForSend,
  type CampaignAudience, type CampaignDetailResponse, type CampaignListResponse, type CampaignRecipient,
  type CampaignStats, type EmailCampaign, type EmailHealth,
} from "./emailCampaign";

export class CampaignError extends Error { constructor(message: string, public status = 400) { super(message); } }
type StoredCampaign = Omit<EmailCampaign, "id"> & { buildCursor?: string | null; workDueAt?: number; scanCursor?: string | null; createdBy?: string };
const NEVER = Number.MAX_SAFE_INTEGER;
const PAGE = 30;
const recipientId = (email: string) => createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
const timestamp = (value: unknown): number => typeof value === "number" ? value : value && typeof value === "object" && "toMillis" in value && typeof value.toMillis === "function" ? value.toMillis() : 0;
const cursorFor = (id: string) => Buffer.from(id).toString("base64url");
function cursorId(value: string | null | undefined, recipient = false) {
  if (!value) return null;
  if (value.length > 200 || !/^[a-zA-Z0-9_-]+$/.test(value)) throw new CampaignError("La página solicitada no es válida.");
  const id = Buffer.from(value, "base64url").toString("utf8");
  if (recipient ? !/^[a-f0-9]{64}$/.test(id) : !validCampaignId(id)) throw new CampaignError("La página solicitada no es válida.");
  return id;
}
export function campaignRow(id: string, data: StoredCampaign): EmailCampaign {
  return { id, name: data.name, audience: data.audience, content: data.content, status: data.status,
    version: data.version, createdAt: data.createdAt, updatedAt: data.updatedAt,
    scheduledAt: data.scheduledAt ?? null, startedAt: data.startedAt ?? null, completedAt: data.completedAt ?? null,
    buildComplete: data.buildComplete, stats: { ...emptyCampaignStats(), ...data.stats }, error: data.error ?? null };
}
export async function emailHealth(): Promise<EmailHealth> {
  const state = (await adminDb().doc("emailSystem/status").get()).data() ?? {};
  return { providerConfigured: !!process.env.RESEND_API_KEY && !!process.env.RESEND_FROM,
    webhookConfigured: !!process.env.RESEND_WEBHOOK_SECRET, cronConfigured: !!process.env.CRON_SECRET,
    lastRunAt: state.lastRunAt ?? null, lastError: state.workerError ?? state.lastError ?? null,
    providerReadAccess: typeof state.providerReadAccess === "boolean" ? state.providerReadAccess : null,
    scheduleIntervalMinutes: 5 };
}
export async function listEmailCampaigns(cursor?: string | null): Promise<CampaignListResponse> {
  const col = adminDb().collection("emailCampaigns");
  let query = col.orderBy("createdAt", "desc").limit(PAGE + 1);
  const previous = cursorId(cursor);
  if (previous) { const doc = await col.doc(previous).get(); if (!doc.exists) throw new CampaignError("Actualiza la lista para continuar."); query = query.startAfter(doc); }
  const keys = Object.keys(emptyCampaignStats());
  // One indexed field per query: no production-only composite index dependency.
  const sumField = (key: string) => col.aggregate({ [key]: AggregateField.sum(`stats.${key}`) }).get();
  const [page, count, active, groups, health] = await Promise.all([
    query.get(), col.count().get(), col.where("status", "in", ["scheduled", "preparing", "sending", "paused", "attention"]).count().get(), Promise.all(keys.map(sumField)), emailHealth(),
  ]);
  const docs = page.docs.slice(0, PAGE);
  return { campaigns: docs.map(d => campaignRow(d.id, d.data() as StoredCampaign)),
    nextCursor: page.size > PAGE ? cursorFor(docs.at(-1)!.id) : null,
    overview: { totalCampaigns: count.data().count, activeCampaigns: active.data().count, stats: Object.fromEntries(keys.map(key => [key, Number(Object.assign({}, ...groups.map(g => g.data()))[key]) || 0])) as unknown as CampaignStats, countsComplete: true }, health };
}
export async function getEmailCampaign(id: string, cursor?: string | null): Promise<CampaignDetailResponse> {
  if (!validCampaignId(id)) throw new CampaignError("Campaña no válida.");
  const ref = adminDb().doc(`emailCampaigns/${id}`), doc = await ref.get();
  if (!doc.exists) throw new CampaignError("No se encontró la campaña.", 404);
  let query = ref.collection("recipients").orderBy(FieldPath.documentId()).limit(PAGE + 1);
  const previous = cursorId(cursor, true); if (previous) query = query.startAfter(previous);
  const rows = await query.get(), docs = rows.docs.slice(0, PAGE), campaign = campaignRow(id, doc.data() as StoredCampaign);
  return { campaign, recipients: docs.map(d => {
    const r = d.data();
    return { id: d.id, email: r.email, locale: r.locale, status: r.status, attempts: r.attempts,
      error: r.error ?? null, providerId: r.providerId ?? null, sentAt: r.sentAt ?? null, deliveredAt: r.deliveredAt ?? null,
      openedAt: r.openedAt ?? null, clickedAt: r.clickedAt ?? null, bouncedAt: r.bouncedAt ?? null, unsubscribedAt: r.unsubscribedAt ?? null } as CampaignRecipient;
  }), nextCursor: rows.size > PAGE ? cursorFor(docs.at(-1)!.id) : null, stats: campaign.stats, statsComplete: campaign.buildComplete };
}
function audit(tx: FirebaseFirestore.Transaction, actor: AuditActor, id: string, action: string) {
  tx.create(adminDb().collection("auditLog").doc(), { action: "email.campaign", actorUid: actor.uid, actorEmail: actor.email,
    summary: `Campaña de email: ${action}`, meta: { campaignId: id, operation: action }, flagged: action !== "save", createdAt: Date.now() });
}
export async function saveEmailCampaign(input: unknown, actor: AuditActor): Promise<EmailCampaign> {
  if (!input || typeof input !== "object") throw new CampaignError("Revisa la campaña.");
  const data = input as Record<string, unknown>;
  if (!validCampaignId(data.id)) throw new CampaignError("Falta la referencia del borrador.");
  const id = data.id.toLowerCase(), name = typeof data.name === "string" ? data.name.trim() : "";
  if (name.length < 2 || name.length > 64 || /[<>@\r\n]/.test(name) || /https?:\/\//i.test(name)) throw new CampaignError("Usa un nombre de 2 a 64 caracteres, sin datos personales ni enlaces.");
  if (!["all", "es", "en"].includes(String(data.audience))) throw new CampaignError("Selecciona los destinatarios.");
  let content; try { content = normalizeCampaignContent(data.content); } catch (error) { throw new CampaignError(error instanceof Error ? error.message : "Revisa el contenido."); }
  const db = adminDb(), ref = db.doc(`emailCampaigns/${id}`);
  return db.runTransaction(async tx => {
    const old = (await tx.get(ref)).data() as StoredCampaign | undefined;
    if (old && old.status !== "draft") throw new CampaignError("Solo se pueden editar campañas en borrador.", 409);
    if (old && data.expectedVersion !== old.version) throw new CampaignError("La campaña cambió. Actualízala antes de guardar.", 409);
    const now = Date.now();
    const next: StoredCampaign = { name, audience: data.audience as CampaignAudience, content, status: "draft", version: (old?.version ?? 0) + 1,
      createdAt: old?.createdAt ?? now, updatedAt: now, scheduledAt: null, startedAt: null, completedAt: null, buildComplete: false,
      stats: emptyCampaignStats(), error: null, createdBy: old?.createdBy ?? actor.uid, workDueAt: NEVER };
    tx.set(ref, next); audit(tx, actor, id, "save"); return campaignRow(id, next);
  });
}
export async function actOnEmailCampaign(id: string, input: Record<string, unknown>, actor: AuditActor): Promise<EmailCampaign> {
  if (!validCampaignId(id)) throw new CampaignError("Campaña no válida.");
  const action = String(input.action), db = adminDb(), ref = db.doc(`emailCampaigns/${id}`);
  return db.runTransaction(async tx => {
    const old = (await tx.get(ref)).data() as StoredCampaign | undefined;
    if (!old) throw new CampaignError("No se encontró la campaña.", 404);
    if (input.expectedVersion !== old.version) throw new CampaignError("La campaña cambió. Actualiza antes de continuar.", 409);
    const next = { ...old, version: old.version + 1, updatedAt: Date.now(), error: null };
    if (action === "start" || action === "schedule") {
      if (old.status !== "draft") throw new CampaignError("Esta campaña ya fue preparada para enviar.", 409);
      if (!process.env.RESEND_API_KEY || !process.env.RESEND_FROM) throw new CampaignError("Configura el servicio de correo antes de enviar.", 409);
      validateCampaignForSend(campaignRow(id, old));
      let scheduledAt: number | null = null;
      if (action === "schedule") {
        try { scheduledAt = campaignScheduledTime(input.scheduledAt); } catch (error) { throw new CampaignError(error instanceof Error ? error.message : "Revisa la fecha de envío."); }
        if (!process.env.CRON_SECRET) throw new CampaignError("La programación automática no está configurada.", 409);
        if (!Number.isSafeInteger(scheduledAt) || scheduledAt < Date.now() + 60_000 || scheduledAt > Date.now() + 366 * 86_400_000) throw new CampaignError("Elige una fecha futura dentro del próximo año.");
      }
      next.status = scheduledAt ? "scheduled" : "preparing"; next.scheduledAt = scheduledAt;
      next.startedAt = scheduledAt ? null : Date.now(); next.workDueAt = scheduledAt ?? Date.now(); next.buildCursor = null;
      // Attribution contains an opaque campaign ID; it uses the website's existing consent controls.
      tx.set(db.doc(`websiteCampaigns/${id}`), { id, name: next.name, source: "email", landing: "/app", createdAt: next.createdAt }, { merge: true });
    } else if (action === "pause") {
      if (!["scheduled", "preparing", "sending"].includes(old.status)) throw new CampaignError("Esta campaña no se está enviando.", 409);
      next.status = "paused"; next.workDueAt = NEVER;
    } else if (action === "resume") {
      if (!["paused", "attention"].includes(old.status)) throw new CampaignError("Esta campaña no está en pausa.", 409);
      next.status = !old.startedAt && old.scheduledAt && old.scheduledAt > Date.now() ? "scheduled" : old.buildComplete ? "sending" : "preparing";
      next.startedAt = old.startedAt ?? (next.status === "scheduled" ? null : Date.now());
      next.workDueAt = next.status === "scheduled" ? old.scheduledAt! : Date.now();
    } else if (action === "cancel") {
      if (["completed", "cancelled"].includes(old.status)) throw new CampaignError("Esta campaña ya terminó.", 409);
      next.status = "cancelled"; next.workDueAt = NEVER; next.completedAt = Date.now();
    } else throw new CampaignError("Acción no válida.");
    tx.set(ref, next); audit(tx, actor, id, action); return campaignRow(id, next);
  });
}

export async function prepareCampaignAudience(id: string) {
  const db = adminDb(), ref = db.doc(`emailCampaigns/${id}`);
  return db.runTransaction(async tx => {
    const c = (await tx.get(ref)).data() as StoredCampaign | undefined;
    if (!c || !["scheduled", "preparing"].includes(c.status) || (c.scheduledAt ?? 0) > Date.now()) return;
    const startedAt = c.startedAt ?? Date.now();
    let query = db.collection("subscribers").orderBy(FieldPath.documentId()).limit(150);
    if (c.buildCursor) query = query.startAfter(c.buildCursor);
    const page = await tx.get(query);
    const selected = page.docs.flatMap(d => {
      const data = d.data(), email = String(data.email || "").trim().toLowerCase(), locale = data.locale === "en" ? "en" : "es";
      const joinedAt = timestamp(data.confirmedAt || data.createdAt);
      if (!isActiveSubscriber(data) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || joinedAt > startedAt || (c.audience !== "all" && c.audience !== locale)) return [];
      return [{ id: recipientId(email), email, locale }];
    });
    const unique = [...new Map(selected.map(r => [r.id, r])).values()];
    const existing = unique.length ? await tx.getAll(...unique.map(r => ref.collection("recipients").doc(r.id))) : [];
    let added = 0;
    unique.forEach((r, i) => {
      if (existing[i].exists) return;
      tx.create(ref.collection("recipients").doc(r.id), { ...r, status: "pending", attempts: 0, error: null, providerId: null,
        sentAt: null, deliveredAt: null, openedAt: null, clickedAt: null, bouncedAt: null, unsubscribedAt: null, createdAt: Date.now() }); added++;
    });
    const done = page.size < 150;
    tx.update(ref, { status: done ? "sending" : "preparing", startedAt, buildCursor: page.docs.at(-1)?.id ?? c.buildCursor ?? null,
      buildComplete: done, "stats.total": FieldValue.increment(added), "stats.queued": FieldValue.increment(added), workDueAt: Date.now(), updatedAt: Date.now() });
  });
}
function campaignButtonUrl(campaign: EmailCampaign, locale: "es" | "en") {
  const raw = campaign.content[locale].ctaUrl; if (!raw) return "";
  const url = new URL(raw);
  if (["notacroissant.com", "www.notacroissant.com"].includes(url.hostname)) { url.searchParams.set("utm_source", "email"); url.searchParams.set("utm_medium", "email"); url.searchParams.set("utm_campaign", campaign.id); url.searchParams.set("lang", locale); }
  return url.toString();
}
async function processRecipients(id: string, deadline: number) {
  const db = adminDb(), ref = db.doc(`emailCampaigns/${id}`);
  const c = (await ref.get()).data() as StoredCampaign | undefined;
  if (!c || c.status !== "sending") return;
  let query = ref.collection("recipients").orderBy(FieldPath.documentId()).limit(30);
  if (c.scanCursor) query = query.startAfter(c.scanCursor);
  const page = await query.get();
  let last: string | null = c.scanCursor ?? null;
  for (const doc of page.docs) {
    if (Date.now() >= deadline) break;
    const state = (await ref.get()).data(); if (state?.status !== "sending") return;
    const row = doc.data() as CampaignRecipient, emailId = namedEmailId(undefined, `campaign:${id}:${doc.id}`);
    const saved = (await db.doc(`emailDeliveries/${emailId}`).get()).data() as StoredEmail | undefined;
    if (saved) {
      if (saved.status === "sending" && (saved.leaseUntil ?? 0) > Date.now()) { last = doc.id; continue; }
      if (saved.automaticRetry || ["queued", "sending"].includes(saved.status)) await dispatchEmail(emailId);
      else await updateCampaignRecipient(id, doc.id, { status: saved.status, attempts: saved.attempts, error: saved.error, providerId: saved.providerId ?? null,
        sentAt: saved.sentAt ?? null, deliveredAt: saved.deliveredAt ?? null, openedAt: saved.openedAt ?? null, clickedAt: saved.clickedAt ?? null });
    } else if (!["suppressed", "disabled"].includes(row.status)) {
      const campaign = campaignRow(id, c), content = c.content[row.locale];
      await sendEmail({ to: row.email, ...announcementEmail(content.subject, content.message, row.locale, { label: content.ctaLabel, url: campaignButtonUrl(campaign, row.locale) }),
        unsubscribeUrl: unsubscribeUrl(row.email, row.locale, id), newsletter: { kind: "marketing" }, campaignId: id, recipientId: doc.id, dedupeKey: `campaign:${id}:${doc.id}` });
    }
    last = doc.id;
    // Keep campaigns conservative so order messages retain provider capacity.
    if (Date.now() + 650 < deadline) await new Promise(resolve => setTimeout(resolve, 650));
  }
  await db.runTransaction(async tx => {
    const current = (await tx.get(ref)).data() as StoredCampaign;
    if (current.status !== "sending") return;
    const finishedScan = page.size < 30 && last === (page.docs.at(-1)?.id ?? current.scanCursor ?? null);
    const pending = current.stats.queued;
    const failures = current.stats.failed + current.stats.unknown;
    // Failed/uncertain recipients stay visible; accepted recipients are never resent.
    const status = finishedScan && pending === 0 ? (failures ? "attention" : "completed") : "sending";
    tx.update(ref, { scanCursor: finishedScan ? null : last, status,
      workDueAt: ["completed", "attention"].includes(status) ? NEVER : Date.now() + 1000,
      ...(status === "completed" ? { completedAt: Date.now() } : {}), updatedAt: Date.now() });
  });
}

/** A bounded, globally leased worker. No campaigns exist until an admin confirms one. */
export async function runEmailWorker(options: { campaignId?: string; budgetMs?: number } = {}) {
  const db = adminDb(), lock = db.doc("emailSystem/worker"), lease = randomUUID(), budget = Math.min(options.budgetMs ?? 40_000, 45_000), deadline = Date.now() + budget;
  const acquired = await db.runTransaction(async tx => {
    const old = (await tx.get(lock)).data(); if ((old?.leaseUntil ?? 0) > Date.now()) return false;
    tx.set(lock, { lease, leaseUntil: Date.now() + 90_000 }); return true;
  });
  if (!acquired) return { busy: true, processed: 0 };
  let processed = 0;
  try {
    await processEmailProviderEvents(20);
    await applyCampaignUnsubscribes();
    await recoverNewsletterLifecycle(5, async event => {
      const ref = db.doc(`emailDeliveries/${namedEmailId(undefined, event.dedupeKey)}`);
      if ((await ref.get()).exists) return true;
      if (Date.now() > deadline - 17_000) return false;
      const mail = event.kind === "confirmation" ? newsletterConfirmationEmail(event.confirmationUrl!, event.locale) : newsletterWelcomeEmail(event.locale);
      await sendEmail({ to: event.email, ...mail, dedupeKey: event.dedupeKey,
        unsubscribeUrl: unsubscribeUrl(event.email, event.locale),
        newsletter: { kind: event.kind === "confirmation" ? "confirmation" : "marketing", confirmationId: event.confirmationId } });
      await new Promise(resolve => setTimeout(resolve, 650));
      return (await ref.get()).exists;
    });
    const due = options.campaignId ? [options.campaignId] : (await db.collection("emailCampaigns").where("workDueAt", "<=", Date.now()).orderBy("workDueAt").limit(10).get()).docs.map(d => d.id);
    for (const id of due) {
      if (Date.now() >= deadline - 2000) break;
      await prepareCampaignAudience(id);
      await processRecipients(id, deadline - 1000); processed++;
    }
    // A manual campaign action must never initiate unrelated cart reminders.
    if (!options.campaignId && Date.now() < deadline - 17_000) {
      await processCartReminders(deadline, async (email, locale, cart) => {
        const link = unsubscribeUrl(email, locale);
        if (!link) return;
        await sendEmail({ to: email, ...cartReminderEmail(locale), unsubscribeUrl: link,
          dedupeKey: "cart:" + cart.id, newsletter: { kind: "marketing", cart } });
      });
    }
    // Only new newsletter records opt into these retries; old transactional failures are not replayed.
    if (Date.now() < deadline - 3000) {
      const retry = await db.collection("emailDeliveries").where("standaloneDueAt", ">", 0).where("standaloneDueAt", "<=", Date.now()).orderBy("standaloneDueAt").limit(20).get();
      for (const doc of retry.docs) {
        if (Date.now() > deadline - 2000) break;
        const r = doc.data() as StoredEmail;
        if (!r.campaignId && (r.nextAttemptAt ?? 0) <= Date.now()) { await dispatchEmail(doc.id); await new Promise(resolve => setTimeout(resolve, 650)); }
      }
    }
    if (Date.now() < deadline - 3000) {
      const check = await db.collection("emailDeliveries").where("nextCheckAt", ">", 0).where("nextCheckAt", "<=", Date.now()).orderBy("nextCheckAt").limit(12).get();
      for (const doc of check.docs) {
        if (Date.now() > deadline - 3000) break;
        if (Date.now() - Number(doc.data().createdAt) > 7 * 86_400_000) { await doc.ref.update({ nextCheckAt: 0 }); continue; }
        await refreshEmailStatus(doc.id); await new Promise(resolve => setTimeout(resolve, 650));
      }
    }
    await db.doc("emailSystem/status").set({ lastRunAt: Date.now(), workerError: null }, { merge: true });
    console.info("[email] worker completed", { campaignsProcessed: processed });
    return { busy: false, processed };
  } catch {
    await db.doc("emailSystem/status").set({ lastRunAt: Date.now(), workerError: "No se pudo completar el lote. Los envíos guardados se conservaron para continuar." }, { merge: true });
    throw new CampaignError("No se pudo completar el lote. Puedes continuar sin repetir los envíos aceptados.", 503);
  } finally {
    await db.runTransaction(async tx => { if ((await tx.get(lock)).data()?.lease === lease) tx.update(lock, { leaseUntil: 0 }); });
  }
}

export async function refreshCampaignDeliveries(id: string) {
  if (!validCampaignId(id)) throw new CampaignError("Campaña no válida.");
  const db = adminDb(), campaign = db.doc(`emailCampaigns/${id}`), data = (await campaign.get()).data();
  if (!data) throw new CampaignError("No se encontró la campaña.", 404);
  let query = db.collection("emailDeliveries").where("campaignId", "==", id).orderBy(FieldPath.documentId()).limit(16);
  if (typeof data.checkCursor === "string" && /^[a-f0-9]{64}$/.test(data.checkCursor)) query = query.startAfter(data.checkCursor);
  const rows = await query.get(), deadline = Date.now() + 35_000;
  let checked = 0, last: string | null = null;
  for (const doc of rows.docs) {
    if (Date.now() >= deadline || checked >= 15) break;
    last = doc.id;
    if (!doc.data().providerId) continue;
    await refreshEmailStatus(doc.id); checked++;
    await new Promise(resolve => setTimeout(resolve, 650));
  }
  await campaign.update({ checkCursor: rows.size < 16 && last === (rows.docs.at(-1)?.id ?? null) ? null : last });
  await applyCampaignUnsubscribes();
  return checked;
}
