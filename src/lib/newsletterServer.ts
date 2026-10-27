import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { FieldPath } from "firebase-admin/firestore";
import { adminDb } from "./firebase/admin";
import type { AuditActor } from "./audit";
import type { Locale } from "./i18n";
import { siteBaseUrl } from "./site";
import {
  NEWSLETTER_CONSENT_VERSION,
  isActiveSubscriber,
  normalizeNewsletterEmail,
  newsletterTimestamp,
  subscriberId,
  subscriberLocale,
  subscriberRow,
  subscriberStatus,
  type SubscriberCounts,
  type SubscriberData,
  type SubscriberFilters,
  type SubscriberRow,
  type SubscribersPage,
} from "./newsletter";
import { confirmationIdFromToken, confirmationToken, newsletterSigningKey } from "./unsubscribe";

export { isActiveSubscriber, subscriberId, subscriberRow } from "./newsletter";

export const CONFIRMATION_LIFETIME_MS = 24 * 60 * 60 * 1000;
const COUNT_READ_LIMIT = 10_000;
const PAGE_SCAN_LIMIT = 1_000;
const QUERY_BATCH = 100;

export class NewsletterInputError extends Error {}
export class NewsletterUnavailableError extends Error {}

export interface NewsletterConfirmationDispatch {
  email: string;
  locale: Locale;
  confirmationId: string;
  url: string;
  dedupeKey: string;
  lifecycleId: string;
}

export interface NewsletterLifecycleDispatch {
  id: string;
  kind: "confirmation" | "welcome";
  email: string;
  locale: Locale;
  confirmationId: string;
  dedupeKey: string;
  confirmationUrl?: string;
}

function lifecycleId(kind: NewsletterLifecycleDispatch["kind"], id: string): string {
  return `${kind}-${id}`;
}

function lifecycleRecord(email: string, locale: Locale, id: string, kind: NewsletterLifecycleDispatch["kind"], now: number) {
  return { email, locale, confirmationId: id, kind, status: "pending", dueAt: now, createdAt: now, updatedAt: now, attempts: 0, leaseUntil: 0 };
}

function confirmationDispatch(email: string, locale: Locale, id: string): NewsletterConfirmationDispatch {
  const token = confirmationToken(id);
  if (!token) throw new NewsletterUnavailableError("La confirmación no está disponible.");
  const url = new URL("/api/newsletter/confirm", siteBaseUrl());
  url.searchParams.set("token", token);
  url.searchParams.set("lang", locale);
  return { email, locale, confirmationId: id, url: url.toString(), dedupeKey: `newsletter-confirmation:${id}`, lifecycleId: lifecycleId("confirmation", id) };
}

/**
 * The public form only records a request. It cannot reactivate a suppressed
 * address, change an active subscriber's language, or assert ownership.
 * A pending generation is reused so concurrent POSTs share the delivery ID.
 */
export async function requestNewsletterSubscription(email: string, locale: Locale): Promise<NewsletterConfirmationDispatch | null> {
  if (!normalizeNewsletterEmail(email)) throw new NewsletterInputError("Email inválido.");
  if (!newsletterSigningKey()) throw new NewsletterUnavailableError("La confirmación no está disponible.");
  const db = adminDb();
  const ref = db.doc(`subscribers/${subscriberId(email)}`);
  const newId = randomBytes(16).toString("hex");
  const now = Date.now();
  return db.runTransaction(async tx => {
    const snapshot = await tx.get(ref);
    const data = snapshot.data() as SubscriberData | undefined;
    if (data && (isActiveSubscriber(data) || subscriberStatus(data) === "suppressed")) return null;
    if (data?.status === "pending" && typeof data.confirmationId === "string" && /^[a-f0-9]{32}$/.test(data.confirmationId) && (newsletterTimestamp(data.confirmationExpiresAt) ?? 0) > now) {
      const challenge = await tx.get(db.doc(`newsletterConfirmations/${data.confirmationId}`));
      if (challenge.exists && challenge.data()?.subscriberId === ref.id) {
        const eventRef = db.doc(`newsletterLifecycle/${lifecycleId("confirmation", data.confirmationId)}`);
        if (!(await tx.get(eventRef)).exists) tx.create(eventRef, lifecycleRecord(email, subscriberLocale(data), data.confirmationId, "confirmation", now));
        return confirmationDispatch(email, subscriberLocale(data), data.confirmationId);
      }
    }
    const expiresAt = now + CONFIRMATION_LIFETIME_MS;
    tx.create(db.doc(`newsletterConfirmations/${newId}`), {
      subscriberId: ref.id,
      locale,
      createdAt: now,
      expiresAt,
      // Optional Firestore TTL can remove expired lookup records. Expiration is
      // enforced above/below independently of whether a TTL policy is enabled.
      deleteAfter: new Date(expiresAt + CONFIRMATION_LIFETIME_MS),
      consumedAt: null,
    });
    tx.create(db.doc(`newsletterLifecycle/${lifecycleId("confirmation", newId)}`), lifecycleRecord(email, locale, newId, "confirmation", now));
    tx.set(ref, {
      email,
      locale,
      status: "pending",
      createdAt: data?.createdAt !== undefined ? data.createdAt : now,
      updatedAt: now,
      legacy: data?.legacy === true || (!!data && typeof data.consentVersion !== "string"),
      consentVersion: NEWSLETTER_CONSENT_VERSION,
      consentSource: "website",
      consentRequestedAt: now,
      confirmationId: newId,
      confirmationExpiresAt: expiresAt,
    }, { merge: true });
    return confirmationDispatch(email, locale, newId);
  });
}

/** Every campaign and retry must call this immediately before provider dispatch. */
export async function isNewsletterEligible(email: string): Promise<boolean> {
  const normalized = normalizeNewsletterEmail(email);
  if (!normalized) return false;
  const snap = await adminDb().doc(`subscribers/${subscriberId(normalized)}`).get();
  return isActiveSubscriber(snap.data());
}

export async function isNewsletterConfirmationEligible(email: string, id?: string): Promise<boolean> {
  const normalized = normalizeNewsletterEmail(email);
  if (!normalized || !id || !/^[a-f0-9]{32}$/.test(id)) return false;
  const data = (await adminDb().doc(`subscribers/${subscriberId(normalized)}`).get()).data();
  return subscriberStatus(data) === "pending" && data?.confirmationId === id && (newsletterTimestamp(data.confirmationExpiresAt) ?? 0) > Date.now();
}

/** A welcome belongs to the exact consent generation that activated it. */
export async function isNewsletterWelcomeEligible(email: string, id?: string): Promise<boolean> {
  const normalized = normalizeNewsletterEmail(email);
  if (!normalized || !id || !/^[a-f0-9]{32}$/.test(id)) return false;
  const data = (await adminDb().doc(`subscribers/${subscriberId(normalized)}`).get()).data();
  return isActiveSubscriber(data) && data?.confirmationId === id;
}

export type NewsletterConfirmationResult = {
  state: "ready" | "confirmed" | "already-confirmed" | "invalid" | "expired" | "blocked";
  locale: Locale;
  welcome?: { email: string; locale: Locale; dedupeKey: string; lifecycleId: string; confirmationId: string };
};

function confirmationState(data: SubscriberData | undefined, challenge: SubscriberData | undefined, id: string, now: number): NewsletterConfirmationResult["state"] {
  if (!data || !challenge) return "invalid";
  if (subscriberStatus(data) === "suppressed") return "blocked";
  if (data.confirmationId !== id) return "invalid";
  if (challenge.consumedAt && isActiveSubscriber(data)) return "already-confirmed";
  if ((newsletterTimestamp(challenge.expiresAt) ?? 0) <= now) return "expired";
  return subscriberStatus(data) === "pending" ? "ready" : "invalid";
}

/** A GET may inspect this result, but never activates or sends anything. */
export async function inspectNewsletterConfirmation(token: string): Promise<NewsletterConfirmationResult> {
  const id = confirmationIdFromToken(token);
  if (!id) return { state: "invalid", locale: "es" };
  const db = adminDb();
  const challenge = (await db.doc(`newsletterConfirmations/${id}`).get()).data();
  if (!challenge || typeof challenge.subscriberId !== "string" || !isSubscriberId(challenge.subscriberId)) return { state: "invalid", locale: "es" };
  const data = (await db.doc(`subscribers/${challenge.subscriberId}`).get()).data();
  return { state: confirmationState(data, challenge, id, Date.now()), locale: subscriberLocale(challenge) };
}

/** Activation and immutable consent evidence are committed together. */
export async function confirmNewsletterSubscription(token: string): Promise<NewsletterConfirmationResult> {
  const id = confirmationIdFromToken(token);
  if (!id) return { state: "invalid", locale: "es" };
  const db = adminDb();
  const challengeRef = db.doc(`newsletterConfirmations/${id}`);
  const now = Date.now();
  return db.runTransaction(async tx => {
    const challenge = (await tx.get(challengeRef)).data();
    if (!challenge || typeof challenge.subscriberId !== "string" || !isSubscriberId(challenge.subscriberId)) return { state: "invalid", locale: "es" };
    const ref = db.doc(`subscribers/${challenge.subscriberId}`);
    const data = (await tx.get(ref)).data();
    const locale = subscriberLocale(challenge);
    const state = confirmationState(data, challenge, id, now);
    if (state !== "ready" && state !== "already-confirmed") return { state, locale };
    const email = normalizeNewsletterEmail(data?.email);
    if (!email) return { state: "invalid", locale };
    const eventRef = db.doc(`newsletterLifecycle/${lifecycleId("welcome", id)}`);
    const event = await tx.get(eventRef);
    const welcome = { email, locale, dedupeKey: `newsletter-welcome:${id}`, lifecycleId: eventRef.id, confirmationId: id };
    if (!event.exists) tx.create(eventRef, lifecycleRecord(email, locale, id, "welcome", now));
    if (state === "already-confirmed") return { state, locale, welcome };
    tx.update(ref, {
      status: "active",
      locale,
      updatedAt: now,
      confirmedAt: now,
      legacy: false,
      consentVersion: NEWSLETTER_CONSENT_VERSION,
      consentSource: "website-confirmation",
      suppressionReason: null,
    });
    tx.update(challengeRef, { consumedAt: now });
    tx.create(ref.collection("consents").doc(id), {
      version: NEWSLETTER_CONSENT_VERSION,
      source: "website-confirmation",
      requestedAt: newsletterTimestamp(challenge.createdAt),
      confirmedAt: now,
      locale,
    });
    return { state: "confirmed", locale, welcome };
  });
}

export function isSubscriberId(value: unknown): value is string {
  if (typeof value !== "string" || !value || value.length > 1500 || value.includes("/")) return false;
  try {
    const email = normalizeNewsletterEmail(decodeURIComponent(value));
    return !!email && subscriberId(email) === value;
  } catch { return false; }
}

export function newsletterRecipientHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

/** Persistent tombstone: deletion must never make retries eligible again. */
export async function unsubscribeNewsletter(
  email: string,
  source: "link" | "one-click" | "admin",
  options: { locale?: Locale; actor?: AuditActor; campaignId?: string; eventId?: string } = {},
): Promise<SubscriberRow> {
  const normalized = normalizeNewsletterEmail(email);
  if (!normalized) throw new NewsletterInputError("Email inválido.");
  if (source === "admin" && !options.actor) throw new NewsletterInputError("Falta la identidad de quien solicita la baja.");
  const db = adminDb();
  const ref = db.doc(`subscribers/${subscriberId(normalized)}`);
  const auditRef = options.actor ? db.collection("auditLog").doc() : null;
  const eventRef = options.campaignId && options.eventId ? db.doc(`newsletterUnsubscribeEvents/${options.eventId}`) : null;
  const now = Date.now();
  return db.runTransaction(async tx => {
    const snapshot = await tx.get(ref);
    if (!snapshot.exists && source === "admin") throw new NewsletterInputError("No se encontró el suscriptor.");
    const data = (snapshot.data() ?? {}) as SubscriberData;
    const status = subscriberStatus(data);
    const oldEvent = eventRef ? await tx.get(eventRef) : null;
    if ((status === "unsubscribed" || status === "suppressed") && data.unsubscribedAt && !data.confirmationId) return subscriberRow(ref.id, data);
    const next = {
      ...data,
      email: normalized,
      locale: data.locale === "en" || data.locale === "es" ? data.locale : options.locale ?? "es",
      status: snapshot.exists && status === "suppressed" ? "suppressed" : "unsubscribed",
      createdAt: data.createdAt ?? null,
      updatedAt: now,
      unsubscribedAt: now,
      firstUnsubscribedAt: data.firstUnsubscribedAt ?? data.unsubscribedAt ?? now,
      unsubscribeSource: source,
      confirmationId: null,
      confirmationExpiresAt: null,
    };
    tx.set(ref, next);
    if (auditRef && options.actor) tx.create(auditRef, {
      action: "newsletter.unsubscribe",
      actorUid: options.actor.uid,
      actorEmail: options.actor.email,
      summary: "Dio de baja a un suscriptor de las novedades por email.",
      meta: { subscriberHash: newsletterRecipientHash(normalized), previousStatus: status },
      flagged: true,
      createdAt: now,
    });
    if (eventRef && !oldEvent?.exists && (status === "active" || status === "pending")) tx.create(eventRef, {
      campaignId: options.campaignId,
      emailHash: newsletterRecipientHash(normalized),
      createdAt: now,
    });
    return subscriberRow(ref.id, next);
  });
}

/** Provider complaints/bounces block marketing, never order/service messages. */
export async function suppressNewsletterRecipient(email: string, reason: "bounced" | "complained", eventId?: string): Promise<void> {
  const normalized = normalizeNewsletterEmail(email);
  if (!normalized || !["bounced", "complained"].includes(reason)) return;
  const db = adminDb();
  const ref = db.doc(`subscribers/${subscriberId(normalized)}`);
  const now = Date.now();
  await db.runTransaction(async tx => {
    const data = (await tx.get(ref)).data() ?? {};
    const nextReason = data.suppressionReason === "complained" ? "complained" : reason;
    if (data.status === "suppressed" && data.suppressionReason === nextReason && !data.confirmationId) return;
    tx.set(ref, {
      email: normalized,
      status: "suppressed",
      locale: subscriberLocale(data),
      createdAt: data.createdAt ?? null,
      updatedAt: now,
      suppressedAt: data.suppressedAt ?? now,
      suppressionReason: nextReason,
      suppressionEventId: typeof eventId === "string" ? eventId.slice(0, 200) : null,
      confirmationId: null,
      confirmationExpiresAt: null,
    }, { merge: true });
  });
}

/** A successful immediate send may retire its durable lifecycle task. */
export async function markNewsletterLifecycleEnqueued(id: string): Promise<void> {
  if (!/^(confirmation|welcome)-[a-f0-9]{32}$/.test(id)) throw new NewsletterInputError("Evento inválido.");
  const db = adminDb(), ref = db.doc(`newsletterLifecycle/${id}`);
  await db.runTransaction(async tx => {
    const data = (await tx.get(ref)).data();
    if (!data || data.status === "enqueued") return;
    tx.update(ref, { status: "enqueued", dueAt: 0, leaseUntil: 0, leaseToken: null, updatedAt: Date.now() });
  });
}

/**
 * Recover the commit-to-mail gap. Callback true means the named delivery row
 * exists, not that the provider delivered/accepted it. emailDeliveries then
 * owns retries. No email module is imported here, avoiding a dependency cycle.
 */
export async function recoverNewsletterLifecycle(
  limit: number,
  dispatch: (event: NewsletterLifecycleDispatch) => Promise<boolean>,
): Promise<{ processed: number; enqueued: number; skipped: number; failed: number }> {
  const result = { processed: 0, enqueued: 0, skipped: 0, failed: 0 };
  const db = adminDb();
  const now = Date.now();
  const amount = Number.isFinite(limit) ? Math.max(1, Math.min(30, Math.floor(limit))) : 10;
  const due = await db.collection("newsletterLifecycle").where("dueAt", ">", 0).where("dueAt", "<=", now).orderBy("dueAt").orderBy(FieldPath.documentId()).limit(amount).get();
  for (const candidate of due.docs) {
    const leaseToken = randomBytes(16).toString("hex");
    const record = await db.runTransaction(async tx => {
      const data = (await tx.get(candidate.ref)).data();
      if (!data || !["pending", "processing"].includes(data.status) || data.dueAt > Date.now() || data.dueAt <= 0 || (data.leaseUntil ?? 0) > Date.now()) return null;
      tx.update(candidate.ref, { status: "processing", leaseToken, leaseUntil: Date.now() + 60_000, dueAt: Date.now() + 60_000, updatedAt: Date.now(), attempts: (data.attempts ?? 0) + 1 });
      return data;
    });
    if (!record) continue;
    result.processed++;
    let outcome: "enqueued" | "cancelled" | "pending" = "pending";
    try {
      const email = normalizeNewsletterEmail(record.email);
      const id = typeof record.confirmationId === "string" ? record.confirmationId : "";
      if (!email || !/^[a-f0-9]{32}$/.test(id) || !["confirmation", "welcome"].includes(record.kind)) outcome = "cancelled";
      else {
        const data = (await db.doc(`subscribers/${subscriberId(email)}`).get()).data();
        const eligible = data?.confirmationId === id && (record.kind === "confirmation"
          ? subscriberStatus(data) === "pending" && (newsletterTimestamp(data.confirmationExpiresAt) ?? 0) > Date.now()
          : isActiveSubscriber(data));
        if (!eligible) outcome = "cancelled";
        else {
          const locale = subscriberLocale(record);
          const confirmation = record.kind === "confirmation" ? confirmationDispatch(email, locale, id) : null;
          const event: NewsletterLifecycleDispatch = {
            id: candidate.id,
            kind: record.kind,
            email,
            locale,
            confirmationId: id,
            dedupeKey: `newsletter-${record.kind}:${id}`,
            ...(confirmation ? { confirmationUrl: confirmation.url } : {}),
          };
          if (await dispatch(event)) outcome = "enqueued";
        }
      }
    } catch { /* Keep the task due for recovery without recording PII/errors from a provider. */ }
    const next = outcome;
    await db.runTransaction(async tx => {
      const current = (await tx.get(candidate.ref)).data();
      if (current?.leaseToken !== leaseToken) return;
      tx.update(candidate.ref, {
        status: next,
        leaseToken: null,
        leaseUntil: 0,
        dueAt: next === "pending" ? Date.now() + Math.min(30 * 60_000, 60_000 * 2 ** Math.min(Number(current.attempts ?? 1) - 1, 5)) : 0,
        updatedAt: Date.now(),
      });
    });
    if (outcome === "enqueued") result.enqueued++;
    else if (outcome === "cancelled") result.skipped++;
    else result.failed++;
  }
  return result;
}

function cursorKey(): Buffer {
  const secret = newsletterSigningKey();
  if (!secret) throw new NewsletterUnavailableError("La paginación de suscriptores no está disponible.");
  return createHash("sha256").update(`newsletter-cursor:v1:${secret}`).digest();
}

function filterIdentity(filters: SubscriberFilters): string {
  return JSON.stringify([filters.status, filters.locale, filters.q]);
}

export function encodeSubscriberCursor(id: string, filters: SubscriberFilters): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cursorKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify({ id, filters: filterIdentity(filters), expiresAt: Date.now() + 60 * 60 * 1000 }), "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decodeSubscriberCursor(token: string, filters: SubscriberFilters): string {
  try {
    if (token.length > 4096 || !/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new Error();
    const [, iv, tag, raw] = token.split(".");
    const decipher = createDecipheriv("aes-256-gcm", cursorKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const data: unknown = JSON.parse(Buffer.concat([decipher.update(Buffer.from(raw, "base64url")), decipher.final()]).toString("utf8"));
    if (!data || typeof data !== "object" || !("id" in data) || !("filters" in data) || !("expiresAt" in data) || typeof data.id !== "string" || !data.id || data.id.length > 1500 || data.id.includes("/") || data.filters !== filterIdentity(filters) || typeof data.expiresAt !== "number" || data.expiresAt <= Date.now()) throw new Error();
    return data.id;
  } catch (error) {
    if (error instanceof NewsletterUnavailableError) throw error;
    throw new NewsletterInputError("La página venció o no corresponde a estos filtros. Vuelve a la primera página.");
  }
}

/**
 * Document-ID pagination includes old records without createdAt/status. Status
 * filtering is performed while scanning, avoiding an unsafe migration or an
 * index that would silently omit those records. Work per request is bounded;
 * even an empty filtered page has a cursor when more documents remain.
 */
export async function listNewsletterSubscribers(filters: SubscriberFilters): Promise<SubscribersPage> {
  const db = adminDb();
  const collection = db.collection("subscribers");
  let base = collection.orderBy(FieldPath.documentId());
  if (filters.q) {
    const prefix = subscriberId(filters.q);
    base = base.startAt(prefix).endAt(`${prefix}\uf8ff`);
  }
  let after = filters.cursor ? decodeSubscriberCursor(filters.cursor, filters) : null;
  const rows: SubscriberRow[] = [];
  let scanned = 0;
  let exhausted = false;
  while (rows.length < filters.limit && scanned < PAGE_SCAN_LIMIT) {
    const batchLimit = Math.min(QUERY_BATCH, PAGE_SCAN_LIMIT - scanned);
    const page = await (after ? base.startAfter(after) : base).limit(batchLimit).get();
    if (page.empty) { exhausted = true; break; }
    for (const doc of page.docs) {
      after = doc.id;
      scanned++;
      const row = subscriberRow(doc.id, doc.data());
      if ((filters.status === "all" || row.status === filters.status) && (filters.locale === "all" || row.locale === filters.locale) && (!filters.q || row.email.toLowerCase().startsWith(filters.q))) rows.push(row);
      if (rows.length === filters.limit) break;
    }
    if (rows.length === filters.limit) break;
    if (page.size < batchLimit) { exhausted = true; break; }
  }
  // Probe after the last inspected document: a full final page needs no cursor.
  if (!exhausted && after) exhausted = (await base.startAfter(after).limit(1).get()).empty;
  const [countSnapshot, aggregate] = await Promise.all([
    collection.orderBy(FieldPath.documentId()).select("email", "status", "locale", "suppressionReason").limit(COUNT_READ_LIMIT + 1).get(),
    collection.count().get(),
  ]);
  const counts: SubscriberCounts = { active: 0, pending: 0, unsubscribed: 0, suppressed: 0, es: 0, en: 0 };
  const activeByLocale = { es: 0, en: 0 };
  for (const doc of countSnapshot.docs.slice(0, COUNT_READ_LIMIT)) {
    const data = doc.data();
    counts[subscriberStatus(data)]++;
    counts[subscriberLocale(data)]++;
    if (isActiveSubscriber(data)) activeByLocale[subscriberLocale(data)]++;
  }
  return { rows, nextCursor: !exhausted && after ? encodeSubscriberCursor(after, filters) : null, total: aggregate.data().count, counts, activeByLocale, countsComplete: countSnapshot.size <= COUNT_READ_LIMIT, scanned };
}
