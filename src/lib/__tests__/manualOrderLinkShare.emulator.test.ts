import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("manual-link-sharing") }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
let db: FirebaseFirestore.Firestore, lib: typeof import("../manualOrderLink");
beforeAll(async () => { if (enabled) { db = emulatorDb("manual-link-sharing"); lib = await import("../manualOrderLink"); } });
beforeEach(async () => {
  if (!enabled) return;
  for (const name of ["orders", "manualOrderLinks"]) await db.recursiveDelete(db.collection(name));
  await db.doc("orders/order-1").set({ userId: "manual", source: "manual", totalCents: 3500, paymentStatus: "pending" });
});
describe.skipIf(!enabled)("manual share link rotation", () => {
  it("keeps a previously shared link valid until replacement is explicitly requested", async () => {
    const first = await lib.issueManualOrderLink("order-1", false);
    const secret = new URL(first.url).hash.split(".")[1];
    await expect(lib.issueManualOrderLink("order-1", false)).rejects.toMatchObject({ code: "LINK_EXISTS", status: 409 });
    expect((await lib.manualOrderFromLink("order-1", secret)).order.id).toBe("order-1");
    await lib.issueManualOrderLink("order-1", true);
    await expect(lib.manualOrderFromLink("order-1", secret)).rejects.toThrow();
    expect((await db.doc("orders/order-1").get()).data()).toMatchObject({ totalCents: 3500, paymentStatus: "pending" });
  });
  it("does not let simultaneous initial clicks silently replace each other's links", async () => {
    const results = await Promise.allSettled([lib.issueManualOrderLink("order-1", false), lib.issueManualOrderLink("order-1", false)]);
    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
    const denied = results.find(result => result.status === "rejected") as PromiseRejectedResult;
    expect(denied.reason.code).toBe("LINK_EXISTS");
  });
});
