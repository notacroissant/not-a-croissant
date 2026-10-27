import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!enabled) throw new Error("An isolated emulator is required");
    return getFirestore(getApps().find(app => app.name === "newsletter") ?? initializeApp({ projectId: "demo-nac-newsletter" }, "newsletter"));
  },
}));
import { parseSubscriberFilters, subscriberId, NEWSLETTER_CONSENT_VERSION } from "../newsletter";
import { confirmationToken } from "../unsubscribe";
import * as newsletter from "../newsletterServer";

let db: FirebaseFirestore.Firestore;
beforeAll(async () => { if (enabled) db = (await import("../firebase/admin")).adminDb(); });
beforeEach(async () => {
  if (!enabled) return;
  for (const col of await db.listCollections()) await db.recursiveDelete(col);
  vi.stubEnv("UNSUBSCRIBE_SECRET", "isolated-newsletter-test-secret");
  vi.stubEnv("RESEND_API_KEY", "isolated-provider-test-key");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://example.com");
});
afterAll(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe.skipIf(!enabled)("subscriber transactions, ownership, and tombstones", () => {
  it("preserves legacy eligibility, timestamp, and locale without silently asserting consent", async () => {
    const original = { email: "legacy@example.com", locale: "es", createdAt: Timestamp.fromMillis(1000) };
    await db.doc(`subscribers/${subscriberId(original.email)}`).set(original);
    expect(await newsletter.isNewsletterEligible(original.email)).toBe(true);
    expect(await newsletter.requestNewsletterSubscription(original.email, "en")).toBeNull();
    const saved = (await db.doc(`subscribers/${subscriberId(original.email)}`).get()).data();
    expect(saved?.createdAt.toMillis()).toBe(1000);
    expect(saved?.locale).toBe("es");
    expect(saved?.confirmedAt).toBeUndefined();
    expect((await db.collection("newsletterConfirmations").get()).empty).toBe(true);
  });

  it("deduplicates concurrent requests and confirmations while recording immutable consent", async () => {
    const email = "new@example.com";
    const requests = await Promise.all(Array.from({ length: 4 }, () => newsletter.requestNewsletterSubscription(email, "en")));
    const first = requests[0]!;
    expect(new Set(requests.map(value => value!.confirmationId)).size).toBe(1);
    expect(new Set(requests.map(value => value!.dedupeKey)).size).toBe(1);
    expect((await db.collection("newsletterConfirmations").get()).size).toBe(1);
    expect((await db.collection("newsletterLifecycle").get()).size).toBe(1);
    expect(await newsletter.isNewsletterEligible(email)).toBe(false);
    expect(await newsletter.isNewsletterConfirmationEligible(email, first.confirmationId)).toBe(true);
    const before = (await db.doc(`subscribers/${subscriberId(email)}`).get()).data()!;
    const token = new URL(first.url).searchParams.get("token")!;
    const results = await Promise.all(Array.from({ length: 4 }, () => newsletter.confirmNewsletterSubscription(token)));
    expect(results.filter(value => value.state === "confirmed")).toHaveLength(1);
    expect(new Set(results.map(value => value.welcome?.dedupeKey)).size).toBe(1);
    const after = (await db.doc(`subscribers/${subscriberId(email)}`).get()).data()!;
    expect(after.createdAt).toBe(before.createdAt);
    expect(after).toMatchObject({ status: "active", consentVersion: NEWSLETTER_CONSENT_VERSION, consentSource: "website-confirmation", legacy: false });
    expect((await db.doc(`subscribers/${subscriberId(email)}`).collection("consents").get()).size).toBe(1);
    expect(await newsletter.isNewsletterEligible(email)).toBe(true);
    expect(await newsletter.isNewsletterWelcomeEligible(email, first.confirmationId)).toBe(true);
    expect(await newsletter.isNewsletterConfirmationEligible(email, first.confirmationId)).toBe(false);
  });

  it("inspection is read-only and an expired confirmation cannot activate", async () => {
    const request = (await newsletter.requestNewsletterSubscription("pending@example.com", "en"))!;
    const token = new URL(request.url).searchParams.get("token")!;
    const ref = db.doc(`subscribers/${subscriberId(request.email)}`);
    const before = (await ref.get()).data();
    expect(await newsletter.inspectNewsletterConfirmation(token)).toEqual({ state: "ready", locale: "en" });
    expect((await ref.get()).data()).toEqual(before);
    await db.doc(`newsletterConfirmations/${request.confirmationId}`).update({ expiresAt: Date.now() - 1 });
    expect((await newsletter.confirmNewsletterSubscription(token)).state).toBe("expired");
    expect(await newsletter.isNewsletterEligible(request.email)).toBe(false);
  });

  it("persists unsubscribe and invalidates both marketing and an outstanding confirmation", async () => {
    const request = (await newsletter.requestNewsletterSubscription("leave@example.com", "en"))!;
    const token = new URL(request.url).searchParams.get("token")!;
    const row = await newsletter.unsubscribeNewsletter(request.email, "link");
    expect(row.status).toBe("unsubscribed");
    expect((await db.doc(`subscribers/${row.id}`).get()).exists).toBe(true);
    expect(await newsletter.isNewsletterEligible(request.email)).toBe(false);
    expect(await newsletter.isNewsletterConfirmationEligible(request.email, request.confirmationId)).toBe(false);
    expect((await newsletter.confirmNewsletterSubscription(token)).state).toBe("invalid");
    const originalDate = row.createdAt;
    const retry = await newsletter.unsubscribeNewsletter(request.email, "one-click");
    expect(retry.createdAt).toBe(originalDate);
    expect(retry.unsubscribedAt).toBe(row.unsubscribedAt);
  });

  it("requires new ownership confirmation after a voluntary unsubscribe", async () => {
    const email = "return@example.com";
    await db.doc(`subscribers/${subscriberId(email)}`).set({ email, locale: "es", createdAt: 1234 });
    await newsletter.unsubscribeNewsletter(email, "link");
    const request = (await newsletter.requestNewsletterSubscription(email, "en"))!;
    expect(await newsletter.isNewsletterEligible(email)).toBe(false);
    expect((await newsletter.confirmNewsletterSubscription(new URL(request.url).searchParams.get("token")!)).state).toBe("confirmed");
    const saved = (await db.doc(`subscribers/${subscriberId(email)}`).get()).data()!;
    expect(saved.createdAt).toBe(1234);
    expect(saved.unsubscribedAt).toBeTypeOf("number");
    expect(saved.locale).toBe("en");
  });

  it.each(["bounced", "complained"] as const)("never reactivates provider %s through a public request", async reason => {
    const request = (await newsletter.requestNewsletterSubscription("blocked@example.com", "en"))!;
    await newsletter.suppressNewsletterRecipient(request.email, reason, "provider-event-1");
    const before = (await db.doc(`subscribers/${subscriberId(request.email)}`).get()).data();
    expect(await newsletter.requestNewsletterSubscription(request.email, "es")).toBeNull();
    expect((await newsletter.confirmNewsletterSubscription(confirmationToken(request.confirmationId))).state).toBe("blocked");
    expect(await newsletter.isNewsletterEligible(request.email)).toBe(false);
    expect(await newsletter.isNewsletterConfirmationEligible(request.email, request.confirmationId)).toBe(false);
    await newsletter.suppressNewsletterRecipient(request.email, reason, "provider-event-1");
    expect((await db.doc(`subscribers/${subscriberId(request.email)}`).get()).data()).toEqual(before);
  });

  it("does not downgrade a complaint and keeps manual unsubscribe audit atomic", async () => {
    const email = "complaint@example.com";
    await newsletter.suppressNewsletterRecipient(email, "complained", "evt-complaint");
    await newsletter.suppressNewsletterRecipient(email, "bounced", "evt-bounce");
    const row = await newsletter.unsubscribeNewsletter(email, "admin", { actor: { uid: "admin", email: "staff@example.com" } });
    expect(row).toMatchObject({ status: "suppressed", suppressionReason: "complained" });
    const audit = await db.collection("auditLog").get();
    expect(audit.size).toBe(1);
    expect(audit.docs[0].data().action).toBe("newsletter.unsubscribe");
    expect(JSON.stringify(audit.docs[0].data())).not.toContain(email);
    await expect(newsletter.unsubscribeNewsletter("missing@example.com", "admin", { actor: { uid: "admin", email: "staff@example.com" } })).rejects.toThrow();
    expect((await db.doc(`subscribers/${subscriberId("missing@example.com")}`).get()).exists).toBe(false);
  });

  it("records one attributed unsubscribe without exposing the address in the event", async () => {
    const email = "campaign@example.com";
    const campaignId = "10000000-1111-2222-3333-444444444444";
    await db.doc(`subscribers/${subscriberId(email)}`).set({ email, locale: "en", createdAt: 1000 });
    await Promise.all(Array.from({ length: 3 }, () => newsletter.unsubscribeNewsletter(email, "one-click", { campaignId, eventId: "a".repeat(64) })));
    const events = await db.collection("newsletterUnsubscribeEvents").get();
    expect(events.size).toBe(1);
    expect(events.docs[0].data()).toMatchObject({ campaignId, emailHash: newsletter.newsletterRecipientHash(email) });
    expect(JSON.stringify(events.docs[0].data())).not.toContain(email);
  });
});

describe.skipIf(!enabled)("durable newsletter lifecycle recovery", () => {
  it("recovers confirmation after a crash between request commit and delivery creation", async () => {
    const request = (await newsletter.requestNewsletterSubscription("recover@example.com", "en"))!;
    const dispatch = vi.fn(async () => true);
    const result = await newsletter.recoverNewsletterLifecycle(5, dispatch);
    expect(result).toEqual({ processed: 1, enqueued: 1, skipped: 0, failed: 0 });
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ id: request.lifecycleId, kind: "confirmation", email: request.email, confirmationId: request.confirmationId, confirmationUrl: request.url, dedupeKey: request.dedupeKey }));
    expect((await db.doc(`newsletterLifecycle/${request.lifecycleId}`).get()).data()).toMatchObject({ status: "enqueued", dueAt: 0 });
    await newsletter.recoverNewsletterLifecycle(5, dispatch);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });

  it("recovers a committed welcome and cancels a now-obsolete confirmation", async () => {
    const request = (await newsletter.requestNewsletterSubscription("welcome@example.com", "es"))!;
    const confirmed = await newsletter.confirmNewsletterSubscription(new URL(request.url).searchParams.get("token")!);
    const dispatch = vi.fn(async () => true);
    const result = await newsletter.recoverNewsletterLifecycle(5, dispatch);
    expect(result).toEqual({ processed: 2, enqueued: 1, skipped: 1, failed: 0 });
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ kind: "welcome", dedupeKey: confirmed.welcome?.dedupeKey, confirmationId: request.confirmationId }));
  });

  it("leases concurrent recovery and retries persistence acknowledgement without creating a second delivery", async () => {
    const request = (await newsletter.requestNewsletterSubscription("lease@example.com", "en"))!;
    let simulatedSends = 0;
    const dispatch = vi.fn(async (event: newsletter.NewsletterLifecycleDispatch) => {
      const ref = db.doc(`emailDeliveries/fixture-${event.id}`);
      if ((await ref.get()).exists) return true;
      await ref.create({ status: "queued", dedupeKey: event.dedupeKey });
      simulatedSends++;
      throw new Error("process died after delivery persistence");
    });
    await Promise.all([newsletter.recoverNewsletterLifecycle(1, dispatch), newsletter.recoverNewsletterLifecycle(1, dispatch)]);
    expect(simulatedSends).toBe(1);
    expect(dispatch).toHaveBeenCalledTimes(1);
    const eventRef = db.doc(`newsletterLifecycle/${request.lifecycleId}`);
    expect((await eventRef.get()).data()).toMatchObject({ status: "pending" });
    await eventRef.update({ dueAt: Date.now() - 1 });
    expect((await newsletter.recoverNewsletterLifecycle(1, dispatch)).enqueued).toBe(1);
    expect(simulatedSends).toBe(1);
  });

  it("backs off failures so another due task can progress", async () => {
    const first = (await newsletter.requestNewsletterSubscription("first@example.com", "es"))!;
    const second = (await newsletter.requestNewsletterSubscription("second@example.com", "en"))!;
    await db.doc(`newsletterLifecycle/${first.lifecycleId}`).update({ dueAt: 1 });
    await db.doc(`newsletterLifecycle/${second.lifecycleId}`).update({ dueAt: 2 });
    const dispatch = vi.fn(async (event: newsletter.NewsletterLifecycleDispatch) => event.email !== first.email);
    expect((await newsletter.recoverNewsletterLifecycle(1, dispatch)).failed).toBe(1);
    expect((await newsletter.recoverNewsletterLifecycle(1, dispatch)).enqueued).toBe(1);
    expect(dispatch.mock.calls.map(([event]) => event.email)).toEqual([first.email, second.email]);
  });

  it("does not dispatch an obsolete welcome after unsubscribe and a new consent generation", async () => {
    const old = (await newsletter.requestNewsletterSubscription("generation@example.com", "en"))!;
    await newsletter.confirmNewsletterSubscription(new URL(old.url).searchParams.get("token")!);
    await newsletter.unsubscribeNewsletter(old.email, "link");
    const current = (await newsletter.requestNewsletterSubscription(old.email, "en"))!;
    await newsletter.confirmNewsletterSubscription(new URL(current.url).searchParams.get("token")!);
    expect(await newsletter.isNewsletterWelcomeEligible(old.email, old.confirmationId)).toBe(false);
    expect(await newsletter.isNewsletterWelcomeEligible(current.email, current.confirmationId)).toBe(true);
    const dispatch = vi.fn(async () => true);
    const result = await newsletter.recoverNewsletterLifecycle(10, dispatch);
    expect(result.enqueued).toBe(1);
    expect(result.skipped).toBe(3);
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ kind: "welcome", confirmationId: current.confirmationId }));
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ confirmationId: old.confirmationId }));
  });
});

describe.skipIf(!enabled)("subscriber listing includes legacy documents and pages safely", () => {
  it("returns filtered pages without duplicates and global counts with explicit active language totals", async () => {
    const records = [
      { email: "a@example.com", locale: "en", status: "active" },
      { email: "b@example.com" },
      { email: "c@example.com", locale: "en", status: "pending" },
      { email: "d@example.com", locale: "en", status: "active", suppressionReason: "bounced" },
      { email: "e@example.com", locale: "es", status: "unsubscribed" },
      { email: "f@example.com", locale: "en", status: "active" },
    ];
    await Promise.all(records.map(value => db.doc(`subscribers/${subscriberId(value.email)}`).set(value)));
    const filters = parseSubscriberFilters(new URLSearchParams("status=active&limit=1"));
    const first = await newsletter.listNewsletterSubscribers(filters);
    expect(first.rows.map(value => value.email)).toEqual(["a@example.com"]);
    expect(first).toMatchObject({ total: 6, countsComplete: true, counts: { active: 3, pending: 1, suppressed: 1, unsubscribed: 1, en: 4, es: 2 }, activeByLocale: { en: 2, es: 1 } });
    const second = await newsletter.listNewsletterSubscribers({ ...filters, cursor: first.nextCursor });
    const third = await newsletter.listNewsletterSubscribers({ ...filters, cursor: second.nextCursor });
    expect(second.rows.map(value => value.email)).toEqual(["b@example.com"]);
    expect(third.rows.map(value => value.email)).toEqual(["f@example.com"]);
    expect(third.nextCursor).toBeNull();
    const prefix = await newsletter.listNewsletterSubscribers(parseSubscriberFilters(new URLSearchParams("q=b%40&locale=es")));
    expect(prefix.rows.map(value => value.email)).toEqual(["b@example.com"]);
    await expect(newsletter.listNewsletterSubscribers({ ...filters, locale: "en", cursor: first.nextCursor })).rejects.toThrow();
  });

  it("returns a continuation through an empty sparse page instead of silently truncating", async () => {
    for (let offset = 0; offset < 1001; offset += 400) {
      const batch = db.batch();
      for (let index = offset; index < Math.min(offset + 400, 1001); index++) {
        const email = `s${String(index).padStart(4, "0")}@example.com`;
        batch.set(db.doc(`subscribers/${subscriberId(email)}`), { email, status: index === 1000 ? "active" : "pending", locale: "en" });
      }
      await batch.commit();
    }
    const filters = parseSubscriberFilters(new URLSearchParams("status=active"));
    const first = await newsletter.listNewsletterSubscribers(filters);
    expect(first.rows).toEqual([]);
    expect(first.scanned).toBe(1000);
    expect(first.nextCursor).toBeTruthy();
    const second = await newsletter.listNewsletterSubscribers({ ...filters, cursor: first.nextCursor });
    expect(second.rows.map(value => value.email)).toEqual(["s1000@example.com"]);
    expect(second.nextCursor).toBeNull();
    expect(second.countsComplete).toBe(true);
  });
});
