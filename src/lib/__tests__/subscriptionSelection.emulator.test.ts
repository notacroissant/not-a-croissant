import { initializeApp, getApps } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_BY_ID } from "../catalog";

const state = vi.hoisted(() => ({ uid: "" }));
const enabled = /^(127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? "");
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  verifyBearer: async () => ({ uid: state.uid }),
  adminDb: () => {
    if (!enabled) throw new Error("Local Firestore emulator required");
    return getFirestore(getApps().find(app => app.name === "subscription-selection")
      ?? initializeApp({ projectId: "demo-nac-subscriptions" }, "subscription-selection"));
  },
}));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "offline", rateLimit: async () => ({ ok: true }), tooManyRequests: vi.fn() }));
vi.mock("@/lib/firebase/catalogServer", () => ({ getCatalogById: async () => CATALOG_BY_ID }));
import { POST } from "@/app/api/subscription/route";
let db: FirebaseFirestore.Firestore;
beforeAll(async () => { if (enabled) db = (await import("../firebase/admin")).adminDb(); });
beforeEach(() => { state.uid = randomUUID(); });
afterEach(async () => { if (enabled) await db.doc(`subscriptions/${state.uid}`).delete(); });

describe.skipIf(!enabled)("subscription selection replacement in Firestore", () => {
  it("removes obsolete product keys while preserving unrelated subscription metadata", async () => {
    const ref = db.doc(`subscriptions/${state.uid}`);
    await ref.set({ uid: state.uid, active: true, items: { dl: 3, cp: 3, retired: 1 }, fulfillment: "pickup", timeSlot: "morning", createdAt: 1 });
    const response = await POST(new Request("https://example.test/api/subscription", {
      method: "POST", body: JSON.stringify({ items: { dl: 6 }, fulfillment: "pickup", active: true }),
    }));
    expect(response.status).toBe(200);
    const saved = (await ref.get()).data()!;
    expect(saved.items).toEqual({ dl: 6 });
    expect(saved).toMatchObject({ timeSlot: "morning", createdAt: 1, lastOrderIssue: null });
  });
});
