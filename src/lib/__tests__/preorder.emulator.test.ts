import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("This test requires the Firestore emulator");
    const app = getApps().find((a) => a.name === "preorder-test")
      ?? initializeApp({ projectId: "demo-nac-preorder" }, "preorder-test");
    return getFirestore(app);
  },
  verifyAdmin: async (header: string | null) => header === "Bearer admin"
    ? { uid: "admin1", email: "owner@example.com" } : null,
}));
const notification = vi.hoisted(() => ({ email: vi.fn(async () => true), push: vi.fn(async () => {}) }));
vi.mock("@/lib/email", () => ({ sendEmail: notification.email }));
vi.mock("@/lib/correosServer", () => ({ destinatariosDeAvisos: async () => ["owner@example.com"] }));
vi.mock("@/lib/push", () => ({ sendAdminPush: notification.push }));
vi.mock("@/lib/rateLimit", () => ({
  rateLimit: async () => ({ ok: true }), clientIp: () => "127.0.0.1", tooManyRequests: vi.fn(),
}));

let db: FirebaseFirestore.Firestore;
let SUBMIT: (req: Request) => Promise<Response>;
let UPDATE: (req: Request) => Promise<Response>;
const data = { name: "Ana", email: "ana@example.com", product: "Clásicas · 2 docenas", date: "2099-03-10", fulfillment: "pickup" };
const submit = (body: unknown = data) => SUBMIT(new Request("http://test/api/preorder", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
}));
const update = (id: string, status: string, token = "admin") => UPDATE(new Request("http://test/api/admin/preorders", {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
  body: JSON.stringify({ id, status }),
}));

beforeAll(async () => {
  if (!emulator) return;
  db = (await import("../firebase/admin")).adminDb();
  ({ POST: SUBMIT } = await import("@/app/api/preorder/route"));
  ({ POST: UPDATE } = await import("@/app/api/admin/preorders/route"));
});
beforeEach(async () => {
  if (!emulator) return;
  for (const name of ["preorders", "auditLog"]) {
    const docs = await db.collection(name).get();
    await Promise.all(docs.docs.map((d) => d.ref.delete()));
  }
  await db.doc("config/store").set({ preordersOpen: true });
  notification.email.mockReset().mockResolvedValue(true);
  notification.push.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe.skipIf(!emulator)("public requests and admin follow-up", () => {
  it.each([
    ["2026-10-11T03:59:59.999Z", 200], // Still Oct 10 in New York
    ["2026-10-11T04:00:00.000Z", 400], // Midnight in New York; Oct 10 is past
  ])("accepts same-day requests until New York midnight at %s", async (at, status) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(at));
    const response = await submit({ ...data, date: "2026-10-10" });
    expect(response.status).toBe(status);
    expect((await db.collection("preorders").get()).size).toBe(status === 200 ? 1 : 0);
    expect(notification.email).toHaveBeenCalledTimes(status === 200 ? 1 : 0);
  });

  it("rechecks the New York date inside the transaction before saving a delayed inquiry", async () => {
    const deadline = Date.parse("2026-10-11T03:59:59.999Z");
    const clock = vi.spyOn(Date, "now").mockReturnValue(deadline);
    const run = db.runTransaction.bind(db);
    vi.spyOn(db, "runTransaction").mockImplementation((callback, options) => {
      clock.mockReturnValue(deadline + 1);
      return run(callback, options);
    });
    const response = await submit({ ...data, date: "2026-10-10" });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: expect.stringContaining("hoy o posterior") });
    expect((await db.collection("preorders").get()).empty).toBe(true);
    expect(notification.email).not.toHaveBeenCalled();
    expect(notification.push).not.toHaveBeenCalled();
  });

  it("stores the request and waits for internal notifications before returning success", async () => {
    const response = await submit();
    expect(response.status).toBe(200);
    const docs = await db.collection("preorders").get();
    expect(docs.size).toBe(1);
    expect(docs.docs[0].data()).toMatchObject({ ...data, status: "new" });
    expect(notification.email).toHaveBeenCalledWith(expect.objectContaining({ to: "owner@example.com" }));
    expect(notification.push).toHaveBeenCalledTimes(1);
    // A public form must not become an arbitrary-email sender.
    expect(notification.email).not.toHaveBeenCalledWith(expect.objectContaining({ to: data.email }));
  });

  it("rejects a request when the store is closed, without saving or notifying", async () => {
    await db.doc("config/store").update({ preordersOpen: false });
    expect((await submit()).status).toBe(409);
    expect((await db.collection("preorders").get()).empty).toBe(true);
    expect(notification.email).not.toHaveBeenCalled();
  });

  it("keeps a saved request successful when notification delivery fails", async () => {
    notification.email.mockRejectedValueOnce(new Error("mail unavailable"));
    expect((await submit()).status).toBe(200);
    expect((await db.collection("preorders").get()).size).toBe(1);
  });

  it.each([null, [], { ...data, product: "" }, { ...data, date: "2099-02-30" },
    { ...data, date: "2020-01-01" }, { ...data, fulfillment: "other" }])("rejects invalid input: %j", async (body) => {
    expect((await submit(body)).status).toBe(400);
    expect((await db.collection("preorders").get()).empty).toBe(true);
  });

  it("escapes customer text in the internal email", async () => {
    await submit({ ...data, name: "<img src=x onerror=alert(1)>" });
    const args = notification.email.mock.calls[0] as unknown as [{ body: string }];
    expect(args[0].body).not.toContain("<img src=x");
    expect(args[0].body).toContain("&lt;img");
  });

  it("allows admins to mark contacted/resolved and reopen, preserving submitted details", async () => {
    await submit();
    const doc = (await db.collection("preorders").get()).docs[0];
    for (const status of ["contacted", "resolved", "new"]) {
      expect((await update(doc.id, status)).status).toBe(200);
      expect((await doc.ref.get()).data()).toMatchObject({ ...data, status, updatedBy: "admin1" });
    }
    expect((await db.collection("auditLog").get()).size).toBe(3);
  });

  it("rejects customers and invalid statuses without changing the request", async () => {
    await submit();
    const doc = (await db.collection("preorders").get()).docs[0];
    expect((await update(doc.id, "resolved", "customer")).status).toBe(403);
    expect((await update(doc.id, "paid")).status).toBe(400);
    expect((await doc.ref.get()).data()?.status).toBe("new");
    expect((await db.collection("auditLog").get()).empty).toBe(true);
  });

  it("returns not found rather than creating an admin-only request from a typo", async () => {
    expect((await update("missing", "resolved")).status).toBe(404);
    expect((await db.collection("preorders").get()).empty).toBe(true);
  });
});
