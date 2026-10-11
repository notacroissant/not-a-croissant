import { beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";

vi.mock("server-only", () => ({}));
let role = "admin";
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => emulatorDb("promotion-stock"),
  verifyStaff: async () => ({ decoded: { uid: "admin", email: "admin@example.test" }, role }),
  verifyAdmin: async () => ({ uid: "admin" }),
}));
vi.mock("@/lib/audit", () => ({ auditLog: async () => {}, actorFrom: () => ({ uid: "admin" }) }));
import { POST } from "@/app/api/admin/products/route";

const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const save = (body: unknown) => POST(new Request("https://example.test/api/admin/products", { method: "POST", body: JSON.stringify(body) }));
beforeEach(async () => {
  role = "admin";
  if (!enabled) return;
  const all = await emulatorDb("promotion-stock").collection("products").get();
  await Promise.all(all.docs.map(d => d.ref.delete()));
});

describe.skipIf(!enabled)("gift inventory survives catalog edits", () => {
  it("retains eleven pieces after a classic gift when the remaining stock is saved", async () => {
    expect((await save({ id: "cf", stock: 11 / 12 })).status).toBe(200);
    const ref = emulatorDb("promotion-stock").doc("products/cf");
    expect((await ref.get()).data()?.stock).toBe(11 / 12);
    expect((await save({ id: "cf", nameEs: "Clásicas" })).status).toBe(200);
    expect((await ref.get()).data()?.stock).toBe(11 / 12);
  });
  it("retains piece fractions for a new custom dozen product", async () => {
    expect((await save({ id: "custom-dozen", nameEs: "Custom", unit: "dozen", priceCents: 3000, stock: 23 / 12 })).status).toBe(200);
    expect((await emulatorDb("promotion-stock").doc("products/custom-dozen").get()).data()?.stock).toBe(23 / 12);
  });
  it("uses the stored custom unit when an editor changes its stock", async () => {
    const ref = emulatorDb("promotion-stock").doc("products/custom-dozen");
    await ref.set({ nameEs: "Custom", unit: "dozen", priceCents: 3000, stock: 2 });
    role = "editor";
    expect((await save({ id: "custom-dozen", unit: "unit", stock: 23 / 12 })).status).toBe(200);
    expect((await ref.get()).data()).toMatchObject({ unit: "dozen", stock: 23 / 12 });
  });
  it("keeps inventory of unit-priced products in whole pieces", async () => {
    expect((await save({ id: "dl", stock: 11.8 })).status).toBe(200);
    expect((await emulatorDb("promotion-stock").doc("products/dl").get()).data()?.stock).toBe(12);
  });
  it("rejects negative stock and still allows unlimited stock", async () => {
    expect((await save({ id: "cf", stock: -0.01 })).status).toBe(400);
    expect((await save({ id: "cf", stock: null })).status).toBe(200);
    expect((await emulatorDb("promotion-stock").doc("products/cf").get()).data()?.stock).toBeNull();
  });
});
