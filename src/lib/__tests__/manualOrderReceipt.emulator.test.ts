import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("manual-receipt-release") }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
let db: FirebaseFirestore.Firestore;
let attach: typeof import("../manualOrderReceipt").attachManualOrderReceipt;
const id = "manual-proof-release", hash = "a".repeat(64), imageHash = "b".repeat(64);
const first = "https://firebasestorage.googleapis.com/v0/b/test/o/first.png";
const second = "https://firebasestorage.googleapis.com/v0/b/test/o/second.png";
const original = { source: "manual", userId: "manual", orderNum: "TEST-ONLY", paymentMethod: "zelle",
  paymentStatus: "pending", totalCents: 3500, zelleProofUrl: null, cancelledAt: null, tipSource: "manual", tipCents: 200 };
beforeAll(async () => {
  if (!enabled) return;
  db = emulatorDb("manual-receipt-release");
  attach = (await import("../manualOrderReceipt")).attachManualOrderReceipt;
});
beforeEach(async () => {
  if (!enabled) return;
  for (const name of ["orders", "manualOrderLinks"]) await db.recursiveDelete(db.collection(name));
  await db.doc(`orders/${id}`).set(original);
  await db.doc(`manualOrderLinks/${id}`).set({ hash, expiresAt: Date.now() + 60_000 });
});
describe.skipIf(!enabled)("manual receipt transactional release safeguards", () => {
  it("accepts one of two concurrent uploads and never marks the bank payment paid", async () => {
    const results = await Promise.allSettled([attach(id, hash, first, imageHash), attach(id, hash, second, imageHash)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    const saved = (await db.doc(`orders/${id}`).get()).data()!;
    expect([first, second]).toContain(saved.zelleProofUrl);
    expect(saved).toMatchObject({ paymentStatus: "pending", totalCents: 3500, tipSource: "manual", tipCents: 200 });
    expect(saved.zelleProofRevision).toBeTruthy();
  });
  it.each([{ paymentStatus: "paid" }, { paymentStatus: "refunded" }, { cancelledAt: 1 },
    { userId: "another-customer" }, { source: "app" }, { paymentMethod: "card" }, { zelleProofUrl: first }])(
    "does not attach after a staff or ownership change: %j", async patch => {
      await db.doc(`orders/${id}`).update(patch);
      await expect(attach(id, hash, second, imageHash)).rejects.toMatchObject({ status: 409 });
      expect((await db.doc(`orders/${id}`).get()).data()).toMatchObject({ ...original, ...patch });
    });
  it("rejects early receipt uploads for a delivery not yet approved", async () => {
    await db.doc(`orders/${id}`).update({ fulfillment: "delivery", confirmedDate: null });
    await expect(attach(id, hash, first, imageHash)).rejects.toMatchObject({ status: 409 });
    expect((await db.doc(`orders/${id}`).get()).data()?.zelleProofUrl).toBeNull();
    await db.doc(`orders/${id}`).update({ confirmedDate: "2026-11-26" });
    await expect(attach(id, hash, first, imageHash)).resolves.toMatchObject({ order: expect.any(Object) });
  });
  it.each(["rotated", "expired", "deleted"])("rejects a %s link at commit time", async change => {
    const ref = db.doc(`manualOrderLinks/${id}`);
    if (change === "deleted") await ref.delete();
    else await ref.update(change === "rotated" ? { hash: "c".repeat(64) } : { expiresAt: Date.now() - 1 });
    await expect(attach(id, hash, first, imageHash)).rejects.toMatchObject({ status: 403 });
    expect((await db.doc(`orders/${id}`).get()).data()?.zelleProofUrl).toBeNull();
  });
});
