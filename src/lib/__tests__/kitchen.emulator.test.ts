import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Emulator required");
    const app = getApps().find(a => a.name === "kitchen-test") ?? initializeApp({ projectId: "demo-nac-kitchen" }, "kitchen-test");
    return getFirestore(app);
  },
  verifyStaff: async (header: string | null, roles: string[]) => {
    const role = header?.replace("Bearer ", "") || "customer";
    return roles.includes(role) ? { role, decoded: { uid: role, email: "test@example.com" } } : null;
  },
}));
vi.mock("next/server", async original => ({ ...await original<typeof import("next/server")>(), after: vi.fn() }));
vi.mock("@/lib/audit", () => ({ auditLog: vi.fn(), actorFrom: () => ({ uid: "admin", email: "test@example.com" }) }));
vi.mock("@/lib/gcal", () => ({ sincronizarEntregaEnSegundoPlano: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(), dateConfirmedEmail: vi.fn(), statusChangeEmail: vi.fn() }));

let db: FirebaseFirestore.Firestore;
let loadKitchen: typeof import("../kitchenServer").loadKitchen;
let changeKitchenOrder: typeof import("../kitchenServer").changeKitchenOrder;
let api: typeof import("@/app/api/kitchen/route");
const DAY = "2099-04-10";
const fixture = (patch: Record<string, unknown> = {}) => ({ orderNum: "TEST-KITCHEN", customerName: "Test", customerEmail: "private@example.com", items: [{ productId: "cf", name: "Clásicas", unit: "dozen", qty: 1 }], dozens: 1, status: 0, fulfillment: "pickup", pickupDate: DAY, confirmedDate: DAY, paymentStatus: "paid", createdAt: Date.now(), cancelledAt: null, ...patch });
const version = async (id = "one") => (await loadKitchen(DAY, "admin", "admin")).orders.find(o => o.id === id)!.version;
beforeAll(async () => {
  if (!emulator) return;
  db = (await import("../firebase/admin")).adminDb();
  ({ loadKitchen, changeKitchenOrder } = await import("../kitchenServer"));
  api = await import("@/app/api/kitchen/route");
});
beforeEach(async () => {
  if (!emulator) return;
  for (const collection of ["orders", "orderNotes", "kitchenOrders", "kitchenConfig", "config", "counters", "products", "driverLocations"]) {
    const snap = await db.collection(collection).get();
    await Promise.all(snap.docs.map(d => d.ref.delete()));
  }
  await db.doc("orders/one").set(fixture());
});
describe.skipIf(!emulator)("kitchen workflow against Firestore", () => {
  it("serializes two simultaneous taps and advances exactly once", async () => {
    const input = { orderId: "one", version: await version(), action: "advance" as const };
    const results = await Promise.allSettled([changeKitchenOrder(input, "admin", "admin"), changeKitchenOrder(input, "admin", "admin")]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect((await db.doc("orders/one").get()).data()?.status).toBe(1);
  }, 20000); // Cold emulator startup plus Firestore's retry backoff under contention.
  it("refuses a stale change after an edit in another screen", async () => {
    const stale = await version();
    await db.doc("orders/one").update({ items: [{ productId: "cz", name: "Congeladas", unit: "dozen", qty: 5 }] });
    await expect(changeKitchenOrder({ orderId: "one", version: stale, action: "advance" }, "admin", "admin")).rejects.toThrow(/cambió/);
  });
  it("undoes only the latest hub advance", async () => {
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "advance" }, "kitchen", "kitchen");
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "undo" }, "kitchen", "kitchen");
    expect((await db.doc("orders/one").get()).data()?.status).toBe(0);
    await expect(changeKitchenOrder({ orderId: "one", version: await version(), action: "undo" }, "kitchen", "kitchen")).rejects.toThrow(/deshacer/);
  });
  it("keeps date-less and unpaid orders behind review", async () => {
    await db.doc("orders/one").update({ confirmedDate: null, paymentStatus: "pending" });
    await expect(changeKitchenOrder({ orderId: "one", version: await version(), action: "advance" }, "kitchen", "kitchen")).rejects.toThrow(/Revisa/);
    await expect(changeKitchenOrder({ orderId: "one", version: await version(), action: "approve" }, "kitchen", "kitchen")).rejects.toMatchObject({ status: 403 });
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "schedule", date: DAY }, "admin", "admin");
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "approve" }, "admin", "admin");
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "advance" }, "kitchen", "kitchen");
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ status: 1, paymentStatus: "pending" });
  });
  it("does not let kitchen staff hand off an unpaid order", async () => {
    await db.doc("orders/one").update({ status: 2, paymentStatus: "pending" });
    await expect(changeKitchenOrder({ orderId: "one", version: await version(), action: "advance", allowUnpaid: true }, "kitchen", "kitchen")).rejects.toThrow(/pago pendiente/);
  });
  it("excludes an internally marked test without leaking the note to staff", async () => {
    await db.doc("orderNotes/one").set({ note: "PEDIDO DE PRUEBA. private details" });
    const data = await loadKitchen(DAY, "kitchen", "kitchen");
    expect(data.orders[0].stage).toBe("excluded");
    expect(JSON.stringify(data)).not.toMatch(/private details|private@example/);
    await expect(changeKitchenOrder({ orderId: "one", version: await version(), action: "advance" }, "admin", "admin")).rejects.toThrow(/excluido/);
  });
  it("loads old completed orders for the selected date", async () => {
    await db.doc("orders/old").set(fixture({ createdAt: 1, status: 4 }));
    expect((await loadKitchen(DAY, "kitchen", "kitchen")).orders.map(o => o.id)).toContain("old");
  });
  it("serializes date confirmations against the remaining daily capacity", async () => {
    const target = "2099-04-11";
    await db.doc("orders/two").set(fixture());
    await db.doc("config/store").set({ maxDozensPerDay: 1 });
    const inputs = await Promise.all(["one", "two"].map(async id => ({ orderId: id, version: await version(id), action: "schedule" as const, date: target })));
    const result = await Promise.allSettled(inputs.map(input => changeKitchenOrder(input, "admin", "admin")));
    expect(result.filter(r => r.status === "fulfilled")).toHaveLength(1);
  }, 20000);
  it("denies customers, editors and drivers, and marks API responses private", async () => {
    for (const role of ["customer", "editor", "driver"]) {
      const response = await api.GET(new Request(`http://test/api/kitchen?date=${DAY}`, { headers: { authorization: `Bearer ${role}` } }));
      expect(response.status).toBe(403);
    }
    const response = await api.GET(new Request(`http://test/api/kitchen?date=${DAY}`, { headers: { authorization: "Bearer kitchen" } }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(JSON.stringify(await response.json())).not.toContain("private@example");
  });
  it("reserves scheduling and production settings for administrators", async () => {
    await expect(changeKitchenOrder({ orderId: "one", version: await version(), action: "schedule", date: DAY }, "kitchen", "kitchen")).rejects.toMatchObject({ status: 403 });
    const response = await api.PUT(new Request("http://test/api/kitchen", { method: "PUT", headers: { authorization: "Bearer kitchen", "content-type": "application/json" }, body: JSON.stringify({ trayCapacity: 12 }) }));
    expect(response.status).toBe(403);
    expect((await db.doc("kitchenConfig/settings").get()).exists).toBe(false);
  });
  it("validates configuration and preserves other product classifications", async () => {
    const put = (body: unknown) => api.PUT(new Request("http://test/api/kitchen", { method: "PUT", headers: { authorization: "Bearer admin", "content-type": "application/json" }, body: JSON.stringify(body) }));
    for (const body of [null, [], { trayCapacity: -1 }, { trayCapacity: 1.5 }, { productId: "cf", kind: ["bake"] }]) expect((await put(body)).status).toBe(400);
    expect((await put({ productId: "coffee", kind: "other" })).status).toBe(200);
    expect((await put({ productId: "cz", kind: "frozen", trayCapacity: 15 })).status).toBe(200);
    expect((await loadKitchen(DAY, "admin", "admin")).config).toEqual({ kinds: { coffee: "other", cz: "frozen" }, trayCapacity: 15 });
  });
});
