import { beforeAll, beforeEach, afterAll, describe, it, expect, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("operations-health"), verifyAdmin: async (header: string) => header === "Bearer admin" ? { uid: "owner" } : null }));
vi.mock("@/lib/guest", () => ({ guestLinkForEmail: async () => null }));
vi.mock("@/lib/correosServer", () => ({ correoApagado: async () => false, destinatariosDeAvisos: async () => ["owner@example.invalid"] }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: async () => ({ ok: true }) }));
let db: FirebaseFirestore.Firestore, ops: typeof import("../operationsHealth"), notify: typeof import("../notifyError").notifyError;
let post: typeof import("@/app/api/admin/operations-check/route").POST;
beforeAll(async () => {
  if (!enabled) return;
  db = emulatorDb("operations-health"); ops = await import("../operationsHealth"); ({ notifyError: notify } = await import("../notifyError"));
  ({ POST: post } = await import("@/app/api/admin/operations-check/route"));
});
beforeEach(async () => {
  if (!enabled) return;
  for (const col of await db.listCollections()) await db.recursiveDelete(col);
  vi.stubEnv("RESEND_API_KEY", "synthetic"); vi.stubEnv("RESEND_FROM", "noreply@example.invalid");
  vi.stubGlobal("fetch", vi.fn(async (_url: unknown, request?: RequestInit) => new Response(JSON.stringify(request?.method === "POST" ? { id: "synthetic-message" } : { last_event: "sent" }))));
});
afterAll(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe.skipIf(!enabled)("operational alert verification", () => {
  it("cannot send an alert without an admin and cannot override its configured recipient", async () => {
    expect((await post(new Request("http://local", { method: "POST" }))).status).toBe(403); expect(fetch).not.toHaveBeenCalled();
    const r = await post(new Request("http://local", { method: "POST", headers: { Authorization: "Bearer admin" }, body: JSON.stringify({ to: "attacker@example.invalid" }) }));
    expect(r.status).toBe(200);
    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body)); expect(payload.to).toBe("owner@example.invalid");
  });
  it("distinguishes acceptance from delivery and keeps send-only provider permissions honest", async () => {
    const initial = await ops.testOperationsAlert(); expect(initial.acceptedCount).toBe(1); expect(initial.deliveredCount).toBe(0);
    const ids = (await db.doc("systemHealth/alerts").get()).data()!.testDeliveryIds;
    await db.doc(`emailDeliveries/${ids[0]}`).update({ checkedAt: 0 });
    vi.mocked(fetch).mockResolvedValueOnce(new Response("{}", { status: 403 }));
    expect((await ops.operationsHealth()).deliveredCount).toBe(0);
    const checkedAt = (await db.doc(`emailDeliveries/${ids[0]}`).get()).data()!.checkedAt as number;
    const requestsAfterRejection = vi.mocked(fetch).mock.calls.length;
    vi.mocked(fetch).mockResolvedValueOnce(new Response(JSON.stringify({ last_event: "delivered" })));
    expect((await ops.operationsHealth()).deliveredCount).toBe(0);
    expect(fetch).toHaveBeenCalledTimes(requestsAfterRejection);
    // Advance only the clock read by the throttle. Fake timers would also
    // intercept Firestore/gRPC deadlines and retries in this emulator test.
    const clock = vi.spyOn(Date, "now").mockReturnValue(checkedAt + 60_001);
    try {
      expect((await ops.operationsHealth()).deliveredCount).toBe(1);
      expect(fetch).toHaveBeenCalledTimes(requestsAfterRejection + 1);
    } finally { clock.mockRestore(); }
  });
  it("awaits the critical email send before recording success and does not report rejected mail as delivered", async () => {
    let release!: (response: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>(r => { release = r; }));
    const result = notify("synthetic check", new Error("synthetic error"));
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    expect((await db.doc("systemHealth/alerts").get()).exists).toBe(false);
    release(new Response("{}", { status: 429 })); await result;
    const health = (await db.doc("systemHealth/alerts").get()).data(); expect(health?.acceptedCount).toBe(0); expect(health?.lastAcceptedAt).toBeUndefined();
  });
});
