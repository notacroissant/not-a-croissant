import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { beforeAll, beforeEach, afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_ACCOUNTS, signedLine } from "../accounting";
import { weeklySummaryPeriod } from "../weeklySummary";

vi.mock("server-only", () => ({}));
const enabled = /^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "");
const state = vi.hoisted(() => ({ recipients: ["owner@example.test"], disabled: false, push: vi.fn(), catalog: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => {
  if (!enabled) throw new Error("Local emulator required");
  return getFirestore(getApps().find(app => app.name === "weekly-summary")
    ?? initializeApp({ projectId: "demo-nac-weekly-summary" }, "weekly-summary"));
} }));
vi.mock("@/lib/correosServer", () => ({ correoApagado: async () => state.disabled, destinatariosDeAvisos: async () => state.recipients }));
vi.mock("@/lib/guest", () => ({ guestLinkForEmail: async () => null }));
vi.mock("@/lib/push", () => ({ sendAdminPush: state.push }));
vi.mock("@/lib/firebase/catalogServer", () => ({ getCatalogById: state.catalog }));
// The transaction report is not a marketing send. Keep unrelated subscription
// side effects outside this focused test; all provider requests are mocked.
vi.mock("@/lib/newsletterServer", () => ({ isNewsletterEligible: async () => false,
  isNewsletterConfirmationEligible: async () => false, suppressNewsletterRecipient: vi.fn() }));
vi.mock("@/lib/emailCampaignMetrics", () => ({ updateCampaignRecipient: vi.fn() }));

let db: FirebaseFirestore.Firestore;
let api: typeof import("@/app/api/cron/weekly-summary/route");
let server: typeof import("../weeklySummaryServer");
const period = weeklySummaryPeriod(Date.now());
const request = (authorization = "Bearer test-weekly-only") => new Request("https://example.test/api/cron/weekly-summary", { headers: { authorization } });
const run = () => api.GET(request());
const posting = (id: string, cents: number, patch: Record<string, unknown> = {}) => ({ id, date: period.start, kind: "expense", origin: "manual",
  lines: [signedLine("ingredients", cents), signedLine("bank", -cents)], ...patch });
async function ledgerSnapshot() {
  const result: Record<string, unknown> = {};
  for (const collection of ["accountingConfig", "accountingAccounts", "accountingEntries", "accountingBills", "accountingSources", "expenses"]) {
    const snap = await db.collection(collection).get();
    result[collection] = snap.docs.map(doc => [doc.id, doc.data()]);
  }
  return result;
}

beforeAll(async () => {
  if (!enabled) return;
  db = (await import("../firebase/admin")).adminDb();
  api = await import("@/app/api/cron/weekly-summary/route");
  server = await import("../weeklySummaryServer");
});
beforeEach(async () => {
  if (!enabled) return;
  for (const collection of await db.listCollections()) await db.recursiveDelete(collection);
  vi.clearAllMocks(); state.recipients = ["owner@example.test"]; state.disabled = false;
  state.push.mockResolvedValue(undefined); state.catalog.mockResolvedValue({});
  vi.stubEnv("RESEND_API_KEY", "synthetic-only"); vi.stubEnv("RESEND_FROM", "noreply@example.test");
  vi.stubEnv("CRON_SECRET", "test-weekly-only");
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    if (url !== "https://api.resend.com/emails" || options?.method !== "POST") throw new Error("Unexpected provider request in isolated test");
    return new Response(JSON.stringify({ id: "synthetic-message" }));
  }));
  const batch = db.batch();
  for (const account of DEFAULT_ACCOUNTS) batch.create(db.doc(`accountingAccounts/${account.id}`), account);
  batch.create(db.doc("accountingConfig/main"), { startDate: "2026-01-01", closedThrough: null, revision: 5,
    bankAccount: "bank", cashAccount: "cash", stripeAccount: "stripe", complete: true,
    lastSyncAt: Date.now(), stripeReadAt: Date.now() });
  await batch.commit();
});
afterEach(() => { vi.restoreAllMocks(); });
afterAll(async () => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); if (db) await db.terminate(); });

describe.skipIf(!enabled)("weekly summary ledger read and delivery", () => {
  it("reads new expenses and paid invoice installments without mutating/importing the books", async () => {
    await db.doc("accountingEntries/manual").set(posting("manual", 1200));
    await db.doc("accountingEntries/partial").set(posting("partial", 300, { origin: "bill", sourceKey: "bill:invoice" }));
    await db.doc("accountingBills/invoice").set({ direction: "payable", amountCents: 5000, paidCents: 300, date: period.start });
    await db.doc("accountingBills/unpaid").set({ direction: "payable", amountCents: 8000, paidCents: 0, date: period.start });
    await db.doc("expenses/old").set({ date: period.start, amountCents: 450 });
    await db.doc("accountingEntries/imported").set(posting("imported", 450, { origin: "expense", sourceKey: "expense:old" }));
    const before = await ledgerSnapshot();
    const result = await server.loadWeeklySummary(Date.now(), db);
    expect(result).toMatchObject({ expenseCents: 1950, netCents: -1950, accountingComplete: true });
    expect(await ledgerSnapshot()).toEqual(before);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("passes the corrected totals through the authenticated route and real mail construction", async () => {
    await db.doc("accountingEntries/manual").set(posting("manual", 1234));
    const response = await run();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ expenseCents: 1234, netCents: -1234, accountingComplete: true,
      periodStart: period.start, periodEnd: period.end, summaryDelivery: { accepted: 1, pending: 0 } });
    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(payload.to).toBe("owner@example.test");
    expect(payload.text).toContain("12.34");
    expect((await db.collection("emailDeliveries").get()).size).toBe(1);
  });
  it("deduplicates concurrent runs and later replays per period and normalized recipient", async () => {
    state.recipients = ["Owner@Example.test", "owner@example.test "];
    const responses = await Promise.all([run(), run()]);
    expect(responses.every(response => [200, 503].includes(response.status))).toBe(true);
    expect((await run()).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(state.push).toHaveBeenCalledTimes(1);
    expect((await db.collection("emailDeliveries").get()).size).toBe(1);
  });
  it("recovers a failed recipient without resending to the successful recipient", async () => {
    state.recipients = ["owner@example.test", "second@example.test"];
    let rejected = false;
    vi.mocked(fetch).mockImplementation(async (_url, options) => {
      const payload = JSON.parse(String(options?.body));
      if (payload.to === "second@example.test" && !rejected) {
        rejected = true;
        return new Response(JSON.stringify({ message: "Synthetic rate limit" }), { status: 429 });
      }
      return new Response(JSON.stringify({ id: `synthetic-${payload.to}` }));
    });
    expect((await run()).status).toBe(503);
    expect((await run()).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(3);
    const calls = vi.mocked(fetch).mock.calls;
    expect((calls[1][1]?.headers as Record<string, string>)["Idempotency-Key"])
      .toBe((calls[2][1]?.headers as Record<string, string>)["Idempotency-Key"]);
    expect((await db.collection("emailDeliveries").get()).size).toBe(2);
    expect(state.push).toHaveBeenCalledTimes(1);
  });
  it("retains the same provider key after an uncertain connection failure", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("Synthetic interrupted response"));
    expect((await run()).status).toBe(503);
    expect((await run()).status).toBe(200);
    const calls = vi.mocked(fetch).mock.calls;
    expect((calls[0][1]?.headers as Record<string, string>)["Idempotency-Key"])
      .toBe((calls[1][1]?.headers as Record<string, string>)["Idempotency-Key"]);
    expect((await db.collection("emailDeliveries").get()).size).toBe(1);
  });
  it("does not treat an intentionally disabled digest as an endless retry failure", async () => {
    state.disabled = true;
    const response = await run();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ summaryDelivery: { disabled: 1, pending: 0 } });
    expect(fetch).not.toHaveBeenCalled();
  });
  it("shows an incomplete snapshot without claiming profit or initializing the ledger", async () => {
    await db.doc("accountingConfig/main").delete();
    const before = await ledgerSnapshot();
    const response = await run(), result = await response.json();
    expect(response.status).toBe(200);
    expect(result).toMatchObject({ accountingComplete: false, netCents: null });
    expect(result.accountingNote).toBeTruthy();
    expect(await ledgerSnapshot()).toEqual(before);
    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(payload.text).toMatch(/parcial|incomplet|pendiente/i);
    expect(payload.text).not.toContain("Ganancia neta");
  });
  it("denies unauthorized cron calls before any provider request or write", async () => {
    const before = await ledgerSnapshot();
    expect((await api.GET(request("Bearer wrong"))).status).toBe(401);
    expect(fetch).not.toHaveBeenCalled();
    expect(state.push).not.toHaveBeenCalled();
    expect(await ledgerSnapshot()).toEqual(before);
  });
  it("keeps the separate subscription pass available when report preparation fails", async () => {
    await db.doc("subscriptions/customer").set({ uid: "customer", active: true, items: {}, fulfillment: "pickup" });
    await db.doc("users/customer").set({ email: "customer@example.test" });
    vi.spyOn(db, "runTransaction").mockRejectedValueOnce(new Error("Synthetic read interruption"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const response = await run();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ accountingComplete: false, netCents: null });
    expect((await db.doc("subscriptions/customer").get()).data()?.lastOrderIssue).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });
});
