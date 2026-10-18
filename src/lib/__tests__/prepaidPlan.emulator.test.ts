import { randomUUID } from "node:crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
import type { Order } from "../types";
vi.mock("server-only", () => ({}));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
vi.mock("@/lib/firebase/admin", async () => ({
  ...await vi.importActual<typeof import("@/lib/firebase/admin")>("@/lib/firebase/admin"),
  adminDb: () => emulatorDb("prepaid-plan"),
  verifyAdmin: async (token: string) => token === "Bearer admin" ? { uid: "admin1", email: "admin@example.test" } : null,
}));
vi.mock("@/lib/gcal", () => ({ sincronizarEntregaEnSegundoPlano: vi.fn() }));
vi.mock("@/lib/direccionServer", () => ({ comprobarDireccion: async () => null, textoDeDireccion: () => "fixture" }));
let db: FirebaseFirestore.Firestore;
let POST: typeof import("@/app/api/admin/manual-order/route").POST;
const body = (over: Record<string, unknown> = {}) => ({ customerName: "Fixture client", customerEmail: "fixture@example.test", customerPhone: "+12125550100", items: [{ productId: "cf", qty: 1 }], fulfillment: "pickup", date: "2026-10-25", paid: true, paymentMethod: "zelle", prepaid: { deliveries: 4, requestId: randomUUID(), amountCents: 12000, paidAt: Date.now() - 60_000 }, ...over });
async function create(data: Record<string, unknown>, token = "admin") {
  const response = await POST(new Request("http://localhost/api/admin/manual-order", { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(data) }));
  return { status: response.status, data: await response.json() };
}
beforeAll(async () => {
  if (!enabled) return;
  db = emulatorDb("prepaid-plan");
  ({ POST } = await import("@/app/api/admin/manual-order/route"));
});
beforeEach(async () => {
  if (!enabled) return;
  for (const name of ["orders", "prepaidPlans", "customerFirstPayments", "auditLog"]) {
    const rows = await db.collection(name).get();
    await Promise.all(rows.docs.map(d => d.ref.delete()));
  }
  await db.doc("config/store").set({ deliveryFeeCents: 700 });
  await db.doc("products/cf").set({ priceCents: 3000, dozenPriceCents: 3000, stock: 20, active: true });
});
describe.skipIf(!enabled)("atomic prepaid manual packages", () => {
  it("creates exactly four paid orders and consumes four deliveries of stock", async () => {
    const request = body();
    const result = await create(request);
    expect(result.status).toBe(200);
    expect(result.data.orderIds).toHaveLength(4);
    const orders = (await db.collection("orders").get()).docs.map(d => d.data() as Order).sort((a,b) => a.prepaidPlan!.deliveryNumber - b.prepaidPlan!.deliveryNumber);
    expect(orders.map(o => o.confirmedDate)).toEqual(["2026-10-25", "2026-11-01", "2026-11-08", "2026-11-15"]);
    expect(orders.every(o => o.paymentStatus === "paid" && o.tipCents === 0 && o.chargedCents === 3000 && o.status === 0)).toBe(true);
    expect(orders.reduce((sum,o) => sum + o.chargedCents!, 0)).toBe(12000);
    expect(new Set(orders.map(o => o.prepaidPlan!.id)).size).toBe(1);
    expect(orders[0].prepaidPlan!.deliveries).toHaveLength(4);
    expect((await db.doc("products/cf").get()).data()!.stock).toBe(16);
    expect((await db.collection("customerFirstPayments").get()).size).toBe(1);
  });
  it("replays concurrent requests without duplicate orders, stock or audit entries", async () => {
    const request = body();
    const results = await Promise.all([create(request), create(request)]);
    expect(results.map(r => r.status)).toEqual([200, 200]);
    expect(results[0].data).toEqual(results[1].data);
    expect((await db.collection("orders").get()).size).toBe(4);
    expect((await db.doc("products/cf").get()).data()!.stock).toBe(16);
    expect((await db.collection("auditLog").get()).size).toBe(1);
    // A replay is still the same result after the catalog price changes.
    await db.doc("products/cf").update({ priceCents: 4000, dozenPriceCents: 4000 });
    expect((await create(request)).data).toEqual(results[0].data);
  });
  it("rejects edited payloads under an already committed attempt key", async () => {
    const request = body();
    await create(request);
    expect((await create({ ...request, date: "2026-10-26" })).status).toBe(409);
    expect((await db.collection("orders").get()).size).toBe(4);
  });
  it.each([3000,11999,12001])("does not create any orders for an incompatible amount %s", async amountCents => {
    const request = body(); request.prepaid.amountCents = amountCents;
    expect((await create(request)).status).toBe(400);
    expect((await db.collection("orders").get()).size).toBe(0);
    expect((await db.collection("prepaidPlans").get()).size).toBe(0);
    expect((await db.doc("products/cf").get()).data()!.stock).toBe(20);
  });
  it("requires admin access and explicit bank confirmation", async () => {
    expect((await create(body(), "customer")).status).toBe(403);
    expect((await create(body({ paid: false }))).status).toBe(400);
    expect((await create(body({ paymentMethod: "card" }))).status).toBe(400);
  });
  it("rejects a future or missing collection date", async () => {
    const request = body(); request.prepaid.paidAt = Date.now() + 86_400_000;
    expect((await create(request)).status).toBe(400);
    request.prepaid.paidAt = 0;
    expect((await create(request)).status).toBe(400);
  });
  it("rolls back every allocation, stock and first-payment marker if commit fails", async () => {
    const original = db.runTransaction.bind(db);
    const spy = vi.spyOn(db, "runTransaction").mockImplementation((handler: (tx: FirebaseFirestore.Transaction) => Promise<unknown>) => original(async tx => {
      const createOriginal = tx.create.bind(tx);
      let packageWrite = false;
      tx.create = ((ref: FirebaseFirestore.DocumentReference, data: FirebaseFirestore.DocumentData) => {
        if (ref.path.startsWith("prepaidPlans/")) packageWrite = true;
        return createOriginal(ref, data);
      }) as typeof tx.create;
      const result = await handler(tx);
      if (packageWrite) throw new Error("fixture abort before commit");
      return result;
    }) as never);
    try { await expect(create(body())).rejects.toThrow("fixture abort"); }
    finally { spy.mockRestore(); }
    expect((await db.collection("orders").get()).size).toBe(0);
    expect((await db.collection("prepaidPlans").get()).size).toBe(0);
    expect((await db.collection("customerFirstPayments").get()).size).toBe(0);
    expect((await db.doc("products/cf").get()).data()!.stock).toBe(20);
  });
  it("rejects nonexistent dates and unsupported counts", async () => {
    expect((await create(body({ date: "2026-02-30" }))).status).toBe(400);
    const request = body(); request.prepaid.deliveries = 5;
    expect((await create(request)).status).toBe(400);
    expect((await db.collection("orders").get()).size).toBe(0);
  });
  it("includes the delivery charge once for each of four deliveries", async () => {
    const request = body({ fulfillment: "delivery", address: { line1: "Fixture street 1", city: "New York", zip: "10001" } });
    request.prepaid.amountCents = 14800;
    expect((await create(request)).status).toBe(200);
    const orders = (await db.collection("orders").get()).docs.map(d => d.data());
    expect(orders.every(o => o.totalCents === 3700 && o.deliveryFeeCents === 700 && o.prepaidPlan.paidTotalCents === 14800)).toBe(true);
  });
  it("still creates one ordinary unpaid order when no package is requested", async () => {
    const request = body({ paid: false });
    delete (request as Partial<typeof request>).prepaid;
    expect((await create(request)).status).toBe(200);
    const orders = (await db.collection("orders").get()).docs;
    expect(orders).toHaveLength(1);
    expect(orders[0].data().paymentStatus).toBe("pending");
    expect(orders[0].data().prepaidPlan).toBeUndefined();
  });
});
