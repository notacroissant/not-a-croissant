import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore, GeoPoint, Timestamp } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, afterAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const auth = vi.hoisted(() => ({ createCustomToken: vi.fn(async (uid: string) => `custom-${uid}`), getUser: vi.fn(async (uid: string) => ({ uid, disabled: false, email: undefined as string | undefined, providerData: [] as unknown[] })) }));
const files = new Map<string, string>();
const storage = { file: (name: string) => ({ name, save: async (raw: string) => { files.set(name, raw); }, download: async () => [Buffer.from(files.get(name) || "")], delete: async () => { files.delete(name); } }), getFiles: async () => [[...files.keys()].map(name => storage.file(name))] };
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => { if (!enabled) throw new Error("Emulator required"); return getFirestore(getApps().find(a => a.name === "reliability") ?? initializeApp({ projectId: "demo-nac-reliability" }, "reliability")); },
  adminAuth: () => auth,
  adminBucket: () => storage,
  verifyAdmin: async (header: string) => header === "Bearer admin" ? { uid: "admin", email: "admin@example.com" } : null,
  verifyBearer: async (header: string) => header === "Bearer account" ? { uid: "account", email: "guest@example.com", email_verified: true } : null,
}));
vi.mock("@/lib/notifyError", () => ({ notifyError: vi.fn(async () => {}) }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "local", rateLimit: async () => ({ ok: true }) }));
let db: FirebaseFirestore.Firestore;
let delivery: typeof import("../emailDelivery"), backup: typeof import("../backup"), backupServer: typeof import("../backupServer"), guest: typeof import("../guest");
const request = (path: string, who = "admin", body?: unknown) => new Request(`https://example.com${path}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${who}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
const payload = { from: "NOT <test@example.com>", to: "guest@example.com", subject: "Order", html: "<p>Order confirmation</p>", text: "Order confirmation" };
beforeAll(async () => {
  if (!enabled) return;
  db = (await import("../firebase/admin")).adminDb();
  delivery = await import("../emailDelivery"); backup = await import("../backup"); backupServer = await import("../backupServer"); guest = await import("../guest");
});
beforeEach(async () => {
  if (!enabled) return;
  for (const col of await db.listCollections()) await db.recursiveDelete(col);
  files.clear(); vi.clearAllMocks();
  vi.stubEnv("RESEND_API_KEY", "test-only-key");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ id: "email-test" }), { status: 200 })));
  auth.getUser.mockImplementation(async uid => ({ uid, disabled: false, email: undefined, providerData: [] }));
});
afterAll(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe.skipIf(!enabled)("durable email history and retries", () => {
  it("records one send under concurrent duplicate notifications", async () => {
    await Promise.all(Array.from({ length: 4 }, () => delivery.sendTrackedEmail(payload, { orderId: "order1" })));
    expect(fetch).toHaveBeenCalledTimes(1);
    const rows = await delivery.emailRows("order1");
    expect(rows).toHaveLength(1); expect(rows[0].status).toBe("sent");
    expect(rows[0]).not.toHaveProperty("payload");
  });
  it("retries rejected sends with the same provider idempotency key", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(new Response("{}", { status: 429 }));
    expect(await delivery.sendTrackedEmail(payload, { orderId: "order1" })).toBe(false);
    const row = (await delivery.emailRows("order1"))[0]; expect(row.status).toBe("failed"); expect(row.retryAllowed).toBe(true);
    expect(await delivery.dispatchEmail(row.id)).toBe(true);
    const calls = vi.mocked(fetch).mock.calls;
    expect((calls[0][1]?.headers as Record<string, string>)["Idempotency-Key"]).toBe((calls[1][1]?.headers as Record<string, string>)["Idempotency-Key"]);
    expect((await delivery.emailRows("order1"))[0].attempts).toBe(2);
  });
  it("does not mistake provider acceptance for inbox delivery", async () => {
    await delivery.sendTrackedEmail(payload, { orderId: "order1" });
    const row = (await delivery.emailRows("order1"))[0]; expect(row.status).toBe("sent");
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ last_event: "delivered" })));
    await delivery.refreshEmailStatus(row.id);
    expect((await delivery.emailRows("order1"))[0].status).toBe("delivered");
    await delivery.dispatchEmail(row.id); expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("keeps uncertainty visible and stops unsafe retries after idempotency expires", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("connection dropped"));
    await delivery.sendTrackedEmail(payload, { orderId: "order1" });
    const row = (await delivery.emailRows("order1"))[0]; expect(row.status).toBe("unknown");
    await db.doc(`emailDeliveries/${row.id}`).update({ firstAttemptAt: Date.now() - 25 * 3_600_000 });
    expect(await delivery.dispatchEmail(row.id)).toBe(false); expect(fetch).toHaveBeenCalledTimes(1);
    expect((await delivery.emailRows("order1"))[0].retryAllowed).toBe(false);
  });
  it("records disabled or unconfigured sends without claiming success", async () => {
    await delivery.sendTrackedEmail(payload, { orderId: "off", disabled: true });
    vi.stubEnv("RESEND_API_KEY", ""); await delivery.sendTrackedEmail(payload, { orderId: "missing" });
    expect((await delivery.emailRows("off"))[0].status).toBe("disabled");
    expect((await delivery.emailRows("missing"))[0].status).toBe("failed"); expect(fetch).not.toHaveBeenCalled();
  });
  it("restricts delivery history and retries to administrators", async () => {
    const api = await import("@/app/api/admin/email-deliveries/route");
    expect((await api.GET(request("/api/admin/email-deliveries", "customer"))).status).toBe(403);
    expect((await api.POST(request("/api/admin/email-deliveries", "customer", { id: "a".repeat(64), action: "retry" }))).status).toBe(403);
  });
});

describe.skipIf(!enabled)("backups can be read and restored without touching the source", () => {
  it("restores typed fields, internal notes, preorders, counters and orphan subcollections", async () => {
    const original = { amount: 3500, when: new Timestamp(1700000000, 123456000), location: new GeoPoint(40.8, -73.9), ref: db.doc("orders/o1"), bytes: Buffer.from("receipt"), list: [null, "text", true], special: NaN, nested: { tag: "timestamp", value: "customer text" } };
    await db.doc("orders/o1").set(original);
    await db.doc("orderNotes/o1").set({ text: "internal" });
    await db.doc("preorders/p1").set({ email: "test@example.com" });
    await db.doc("counters/orders").set({ value: 42 });
    await db.doc("missing/parent/children/child").set({ active: true });
    await db.doc("rateLimits/temporary").set({ count: 1 });
    const file = await backup.makeBackup(db);
    expect(file.documents.map(d => d.path)).toEqual(expect.arrayContaining(["orders/o1", "orderNotes/o1", "preorders/p1", "counters/orders", "missing/parent/children/child"]));
    expect(file.documents.map(d => d.path)).not.toContain("rateLimits/temporary");
    const target = `demo-restore-${randomUUID().slice(0, 8)}`;
    expect(await backup.restoreBackupInEmulator(target, JSON.stringify(file))).toMatchObject({ restored: 5, sha256: file.sha256 });
    expect((await db.doc("orders/o1").get()).data()?.when).toEqual(original.when);
  }, 30_000);
  it("detects corruption and refuses production restore destinations", async () => {
    await db.doc("orders/o1").set({ total: 3000 }); const file = await backup.makeBackup(db);
    file.documents[0].path = "orders/different";
    expect(() => backup.readBackup(JSON.stringify(file), db)).toThrow(/integridad/);
    await expect(backup.restoreBackupInEmulator("production-project", "{}")).rejects.toThrow(/emulador/);
  });
  it("saves, downloads and verifies a new backup before marking it healthy", async () => {
    await db.doc("orders/o1").set({ total: 3000 });
    expect(await backupServer.runBackup()).toMatchObject({ state: "ok", documentCount: 1 });
    expect(await backupServer.backupStatus()).toMatchObject({ state: "ok", stale: false, documentCount: 1 });
    expect(files.size).toBe(1);
  });
  it("keeps a previous restore tied to its original copy when a daily backup is newer", async () => {
    const createdAt = Date.now() - 3 * 86_400_000;
    const restoredBackup = { createdAt, sha256: "a".repeat(64), documentCount: 4 };
    await db.doc("systemHealth/backup").set({ lastRestoreVerifiedAt: createdAt + 1000, restoredBackup,
      lastSuccessAt: Date.now(), backupCreatedAt: createdAt });
    expect((await backupServer.backupStatus()).stale).toBe(true);
    await db.doc("orders/o1").set({ total: 3000 });
    await backupServer.runBackup();
    expect(await backupServer.backupStatus()).toMatchObject({ stale: false, documentCount: 1,
      lastRestoreVerifiedAt: createdAt + 1000, restoredBackup });
    expect((await db.doc("systemHealth/backup").get()).data()?.backupCreatedAt).toBeGreaterThan(createdAt);
  });
  it("keeps the last good copy visible when a later backup cannot be encoded", async () => {
    await db.doc("orders/o1").set({ total: 3000 }); await backupServer.runBackup();
    const previous = await backupServer.backupStatus();
    const spy = vi.spyOn(storage, "file").mockImplementationOnce(() => { throw new Error("Storage unavailable"); });
    expect(await backupServer.runBackup()).toMatchObject({ state: "error" }); spy.mockRestore();
    expect(await backupServer.backupStatus()).toMatchObject({ state: "error", lastSuccessAt: previous.lastSuccessAt }); expect(files.size).toBe(1);
  });
});

describe.skipIf(!enabled)("guest checkout and private order access", () => {
  async function seedGuest() {
    const contact = guest.guestContact({ name: "Guest customer", email: "guest@example.com", phone: "2125551234" })!;
    await guest.startGuest(contact); const users = await db.collection("users").get(); const uid = users.docs[0].id;
    await db.doc("orders/o1").set({ userId: uid, customerEmail: contact.email, paymentStatus: "pending" });
    return uid;
  }
  it("creates a separate customer session without registering the supplied email", async () => {
    const uid = await seedGuest(); const profile = (await db.doc(`users/${uid}`).get()).data();
    expect(uid).toMatch(/^guest_/); expect(profile).toMatchObject({ role: "customer", guest: true, email: "", guestContactEmail: "guest@example.com" });
    expect(auth.createCustomToken).toHaveBeenCalledWith(uid, { guest: true });
  });
  it("validates guest contact details", () => {
    expect(guest.guestContact({ name: "A", email: "bad", phone: "2" })).toBeNull();
    expect(guest.guestContact({ name: "Ana", email: " GUEST@example.com ", phone: "2125551234" })?.email).toBe("guest@example.com");
  });
  it("only issues a scoped link for the matching customer email", async () => {
    const uid = await seedGuest();
    expect(await guest.guestLinkForEmail("o1", "someone@example.com")).toBeNull();
    const url = await guest.guestLinkForEmail("o1", "guest@example.com");
    expect(url).toContain("/guest#"); expect(await guest.guestLinkForEmail("o1", "guest@example.com")).toBe(url);
    auth.createCustomToken.mockClear();
    const linked = await guest.guestOrderFromLink(url!.split("#")[1]);
    expect(linked.order).toMatchObject({ id: "o1", userId: uid });
    await expect(guest.openGuestOrderInAccount(linked, null, true)).rejects.toMatchObject({ code: "ACCOUNT_REQUIRED" });
    expect(auth.createCustomToken).not.toHaveBeenCalled();
  });
  it("rejects invalid or expired links and an outdated recipient", async () => {
    await seedGuest();
    const token = (await guest.guestLinkForEmail("o1", "guest@example.com"))!.split("#")[1];
    await expect(guest.guestOrderFromLink("wrong")).rejects.toThrow();
    await db.doc("orders/o1").update({ customerEmail: "updated@example.com" });
    await expect(guest.guestOrderFromLink(token)).rejects.toThrow(/disponible/);
    await db.doc("orders/o1").update({ customerEmail: "guest@example.com" });
    await db.doc(`guestAccess/${guest.guestHash(token)}`).update({ expiresAt: 1 });
    await expect(guest.guestOrderFromLink(token)).rejects.toThrow(/caducado/);
  });
  it("opens a customer link for an admin without claiming it or issuing a guest session", async () => {
    const uid = await seedGuest(), token = (await guest.guestLinkForEmail("o1", "guest@example.com"))!.split("#")[1];
    await db.doc("orders/o1").update({ orderNum: "NOT-123" });
    await db.doc("users/admin").set({ role: "admin" });
    auth.createCustomToken.mockClear();
    const linked = await guest.guestOrderFromLink(token);
    expect(await guest.openGuestOrderInAccount(linked, { uid: "admin", email: "admin@example.com" }, false)).toEqual({ destination: "/app/admin?s=pedidos&q=NOT-123" });
    expect((await db.doc("orders/o1").get()).data()?.userId).toBe(uid);
    expect(auth.createCustomToken).not.toHaveBeenCalled();
    await db.doc("users/admin").update({ guest: true });
    await expect(guest.openGuestOrderInAccount(linked, { uid: "admin", email: "admin@example.com" }, false)).rejects.toMatchObject({ code: "ACCOUNT_MISMATCH" });
  });
  it("lets an existing owner reopen the order without repeating email verification", async () => {
    await seedGuest();
    const token = (await guest.guestLinkForEmail("o1", "guest@example.com"))!.split("#")[1];
    await db.doc("orders/o1").update({ userId: "account" });
    const linked = await guest.guestOrderFromLink(token);
    expect(await guest.openGuestOrderInAccount(linked, { uid: "account", email_verified: false }, false)).toEqual({ orderId: "o1" });
  });
  it("claims only the linked order after verifying both the link and the matching account", async () => {
    const uid = await seedGuest(), token = (await guest.guestLinkForEmail("o1", "guest@example.com"))!.split("#")[1];
    await db.doc("orders/other").set({ userId: uid, customerEmail: "guest@example.com" });
    const linked = await guest.guestOrderFromLink(token);
    const account = { uid: "account", email: "guest@example.com", email_verified: true };
    await expect(guest.openGuestOrderInAccount(linked, { ...account, email: "wrong@example.com" }, true)).rejects.toMatchObject({ code: "ACCOUNT_MISMATCH" });
    await expect(guest.openGuestOrderInAccount(linked, { ...account, email_verified: false }, true)).rejects.toMatchObject({ code: "ACCOUNT_MISMATCH" });
    await expect(guest.openGuestOrderInAccount(linked, account, false)).rejects.toMatchObject({ code: "ACCOUNT_MISMATCH" });
    expect(await guest.openGuestOrderInAccount(linked, account, true)).toEqual({ orderId: "o1" });
    expect((await db.doc("orders/o1").get()).data()?.userId).toBe("account"); expect((await db.doc("orders/other").get()).data()?.userId).toBe(uid);
    await expect(guest.openGuestOrderInAccount(await guest.guestOrderFromLink(token), { uid, guest: true }, true)).rejects.toMatchObject({ code: "ACCOUNT_REQUIRED" });
  });
});

describe.skipIf(!enabled)("manual payment dates", () => {
  async function seedPaid(extra = {}) {
    await db.doc("orders/manual").set({ orderNum: "TEST-1", userId: "customer", totalCents: 3000, paymentMethod: "zelle", paymentStatus: "paid", createdAt: 1, ...extra });
    return import("@/app/api/admin/orders/payment/route");
  }
  it("lets an admin date a historical payment without changing the total or payment state", async () => {
    const api = await seedPaid(), paidAt = Date.now() - 86400000;
    expect((await api.POST(request("/api/admin/orders/payment", "admin", { orderId: "manual", paidAt }))).status).toBe(200);
    expect((await db.doc("orders/manual").get()).data()).toMatchObject({ paidAt, paidAtSource: "manual", totalCents: 3000, paymentStatus: "paid" });
  });
  it("rejects customer changes, future dates and edits to a date verified by Stripe", async () => {
    const paidAt = Date.now() - 86400000, api = await seedPaid({ paidAt, paidAtSource: "stripe" });
    expect((await api.POST(request("/api/admin/orders/payment", "customer", { orderId: "manual", paidAt }))).status).toBe(403);
    expect((await api.POST(request("/api/admin/orders/payment", "admin", { orderId: "manual", paidAt: Date.now() + 86400000 }))).status).toBe(400);
    expect((await api.POST(request("/api/admin/orders/payment", "admin", { orderId: "manual", paidAt: paidAt - 1000 }))).status).toBe(409);
    expect((await db.doc("orders/manual").get()).data()?.paidAt).toBe(paidAt);
  });
});
