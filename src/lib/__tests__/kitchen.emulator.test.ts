import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { after } from "next/server";
import { dateConfirmedEmail, sendEmail, statusChangeEmail } from "@/lib/email";

const emulator = !!process.env.FIRESTORE_EMULATOR_HOST;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("Emulator required");
    const app = getApps().find(a => a.name === "kitchen-test") ?? initializeApp({ projectId: "demo-nac-kitchen" }, "kitchen-test");
    return getFirestore(app);
  },
  verifyBearer: async (header: string | null) => header ? { uid: header.replace("Bearer ", "") } : null,
  verifyAdmin: async (header: string | null) => header === "Bearer admin" ? { uid: "admin" } : null,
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
let markKitchenOrdersReady: typeof import("../kitchenServer").markKitchenOrdersReady;
let api: typeof import("@/app/api/kitchen/route");
let configApi: typeof import("@/app/api/admin/config/route");
let scheduleApi: typeof import("@/app/api/orders/confirm-date/route");
const DAY = "2099-04-10";
const fixture = (patch: Record<string, unknown> = {}) => ({ orderNum: "TEST-KITCHEN", customerName: "Test", customerEmail: "private@example.com", items: [{ productId: "cf", name: "Clásicas", unit: "dozen", qty: 1 }], dozens: 1, status: 0, fulfillment: "pickup", pickupDate: DAY, confirmedDate: DAY, paymentStatus: "paid", createdAt: Date.now(), cancelledAt: null, ...patch });
const version = async (id = "one") => (await loadKitchen(DAY, "admin", "admin")).orders.find(o => o.id === id)!.version;
beforeAll(async () => {
  if (!emulator) return;
  db = (await import("../firebase/admin")).adminDb();
  ({ loadKitchen, changeKitchenOrder, markKitchenOrdersReady } = await import("../kitchenServer"));
  api = await import("@/app/api/kitchen/route");
  configApi = await import("@/app/api/admin/config/route");
  scheduleApi = await import("@/app/api/orders/confirm-date/route");
});
beforeEach(async () => {
  if (!emulator) return;
  vi.clearAllMocks();
  for (const collection of ["deliveryPhotos", "orders", "orderNotes", "kitchenOrders", "kitchenConfig", "config", "counters", "products", "driverLocations"]) {
    const snap = await db.collection(collection).get();
    await Promise.all(snap.docs.map(d => d.ref.delete()));
  }
  await db.doc("orders/one").set(fixture());
});
describe.skipIf(!emulator)("kitchen workflow against Firestore", () => {
  it("only accepts a photo from the assigned driver at handoff and emails once", async () => {
    const sharp = (await import("sharp")).default;
    const bytes = await sharp({ create: { width: 30, height: 50, channels: 3, background: "green" } }).jpeg().toBuffer();
    const deliveryPhoto = "data:image/jpeg;base64," + bytes.toString("base64");
    const { POST } = await import("@/app/api/orders/advance/route");
    const deliver = (uid: string) => POST(new Request("https://example.org", { method: "POST", headers: { authorization: "Bearer " + uid }, body: JSON.stringify({orderId:"one", expectedStatus:3, deliveryPhoto}) }));
    await db.doc("users/rider").set({role:"driver"});
    await db.doc("users/other").set({role:"driver"});
    await db.doc("orders/one").update({ assignedDriverUid:"rider", status:2, fulfillment:"delivery", userId:"owner" });
    expect((await deliver("rider")).status).toBe(409);
    await db.doc("orders/one").update({status:3});
    expect((await deliver("other")).status).toBe(403);
    expect((await db.doc("deliveryPhotos/one").get()).exists).toBe(false);
    expect((await deliver("rider")).status).toBe(200);
    expect((await db.doc("deliveryPhotos/one").get()).exists).toBe(true);
    expect((await deliver("rider")).ok).toBe(false);
    expect(statusChangeEmail).toHaveBeenCalledWith("TEST-KITCHEN", 4, "delivery", undefined, true, false);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const { expireDeliveryPhotos } = await import("../deliveryPhotoServer");
    await expireDeliveryPhotos(Date.now() + 31 * 86400000);
    expect((await db.doc("deliveryPhotos/one").get()).exists).toBe(false);
  });
  it("stores only the processed delivery image, restricts access and revokes it on undo", async () => {
    const sharp = (await import("sharp")).default;
    const bytes = await sharp({ create: { width: 1300, height: 660, channels: 3, background: "#fbf0da" } }).jpeg().withMetadata().toBuffer();
    const deliveryPhoto = "data:image/jpeg;base64," + bytes.toString("base64");
    const ref = db.doc("orders/one");
    await ref.update({ status: 3, fulfillment: "delivery", userId: "owner" });
    const input = { action: "advance" as const, orderId: "one", version: await version(), deliveryPhoto };
    await expect(changeKitchenOrder({ ...input, deliveryPhoto: "data:image/jpeg;base64,aaaa" }, "admin", "admin")).rejects.toThrow();
    expect((await ref.get()).data()?.status).toBe(3);
    await changeKitchenOrder(input, "admin", "admin");
    expect((await ref.get()).data()?.status).toBe(4);
    expect((await ref.get()).data()?.deliveryPhoto).toBeUndefined();
    await expect(changeKitchenOrder(input, "admin", "admin")).rejects.toThrow();
    const { POST } = await import("@/app/api/orders/delivery-photo/route");
    const read = (user: string) => POST(new Request("https://example.org", { method:"POST", headers:{ Authorization:"Bearer " + user }, body:JSON.stringify({orderId:"one"}) }));
    expect((await read("other")).status).toBe(404);
    const found = await read("owner");
    expect(found.status).toBe(200);
    expect(found.headers.get("Cache-Control")).toContain("no-store");
    const meta = await sharp(Buffer.from(await found.arrayBuffer())).metadata();
    expect(meta.width).toBe(1080);
    expect(meta.exif).toBeUndefined();
    await changeKitchenOrder({ action:"undo", orderId:"one", version: await version() }, "admin", "admin");
    expect((await read("owner")).status).toBe(404);
    expect((await db.doc("deliveryPhotos/one").get()).exists).toBe(false);
    await changeKitchenOrder({ action:"advance", orderId:"one", version: await version() }, "admin", "admin");
    expect((await ref.get()).data()?.status).toBe(4);
    expect((await read("owner")).status).toBe(404);
  });
  const batch = async (ids = ["one", "two"], date = DAY) => ({ action: "ready-many" as const, date, slot: "all" as const, orders: await Promise.all(ids.map(async orderId => ({ orderId, version: await version(orderId) }))) });
  it("marks a selected batch ready and preserves each order's previous state for undo", async () => {
    await db.doc("orders/two").set(fixture({ orderNum: "TEST-TWO", status: 1, items: [{ productId: "cz", name: "Congeladas", unit: "dozen", qty: 2 }] }));
    await db.doc("orders/unselected").set(fixture());
    await markKitchenOrdersReady(await batch(), "kitchen", "kitchen");
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ status: 2, paymentStatus: "paid" });
    expect((await db.doc("orders/two").get()).data()).toMatchObject({ status: 2, paymentStatus: "paid" });
    expect((await db.doc("orders/unselected").get()).data()?.status).toBe(0);
    await changeKitchenOrder({ orderId: "two", version: await version("two"), action: "undo" }, "kitchen", "kitchen");
    expect((await db.doc("orders/two").get()).data()?.status).toBe(1);
    expect((await db.doc("orders/one").get()).data()?.status).toBe(2);
  });
  it.each([
    { confirmedDate: null }, { paymentStatus: "pending" }, { balanceDueCents: 100 },
    { cancelledAt: 1 }, { status: 2 }, { items: [{ productId: "unknown", unit: "unit", qty: 1 }] },
  ])("rejects the entire batch when one order is not eligible: %j", async patch => {
    await db.doc("orders/two").set(fixture(patch));
    await expect(markKitchenOrdersReady(await batch(), "admin", "admin")).rejects.toThrow();
    expect((await db.doc("orders/one").get()).data()?.status).toBe(0);
    expect((await db.doc("kitchenOrders/one").get()).exists).toBe(false);
  });
  it("does not partially save a batch containing an edited order", async () => {
    await db.doc("orders/two").set(fixture());
    const input = await batch();
    await db.doc("orders/two").update({ notes: "Otra caja" });
    await expect(markKitchenOrdersReady(input, "admin", "admin")).rejects.toThrow(/cambió/);
    expect((await db.doc("orders/one").get()).data()?.status).toBe(0);
    expect((await db.doc("orders/two").get()).data()?.status).toBe(0);
  });
  it("keeps batches inside the selected date and time slot", async () => {
    await db.doc("orders/two").set(fixture({ timeSlot: "midday" }));
    await expect(markKitchenOrdersReady({ ...await batch(), slot: "morning" }, "admin", "admin")).rejects.toThrow(/fecha y franja/);
    await expect(markKitchenOrdersReady(await batch(["one", "two"], "2099-04-11"), "admin", "admin")).rejects.toThrow(/fecha y franja/);
    expect((await db.doc("orders/one").get()).data()?.status).toBe(0);
  });
  it("validates batch limits, duplicate IDs and permissions before modifying orders", async () => {
    const one = { orderId: "one", version: await version() };
    const post = (role: string, orders: unknown[]) => api.POST(new Request("http://test/api/kitchen", { method: "POST", headers: { authorization: `Bearer ${role}`, "content-type": "application/json" }, body: JSON.stringify({ action: "ready-many", date: DAY, slot: "all", orders }) }));
    for (const role of ["customer", "editor", "driver"]) expect((await post(role, [one])).status).toBe(403);
    for (const orders of [[], [one, one], Array(21).fill(one), [{ ...one, orderId: "../secret" }]]) expect((await post("admin", orders)).status).toBe(400);
    expect((await db.doc("orders/one").get()).data()?.status).toBe(0);
  });
  it("serializes repeated batch requests and queues each ready notification once", async () => {
    await db.doc("orders/two").set(fixture({ orderNum: "TEST-TWO" }));
    const input = await batch();
    const post = () => api.POST(new Request("http://test/api/kitchen", { method: "POST", headers: { authorization: "Bearer kitchen", "content-type": "application/json" }, body: JSON.stringify(input) }));
    const responses = await Promise.all([post(), post()]);
    expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
    for (const [callback] of vi.mocked(after).mock.calls) if (typeof callback === "function") await callback();
    expect(statusChangeEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect((await db.doc("orders/one").get()).data()?.status).toBe(2);
    expect((await db.doc("orders/two").get()).data()?.status).toBe(2);
  }, 20000);
  it("keeps a just-delivered future order available to undo in the general panel", async () => {
    await db.doc("orders/one").update({ confirmedDate: "2099-04-12", pickupDate: "2099-04-12", status: 2 });
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "advance" }, "admin", "admin");
    expect((await loadKitchen(DAY, "admin", "admin")).orders.some(o => o.id === "one")).toBe(false);
    const focused = await loadKitchen(DAY, "admin", "admin", "one");
    expect(focused.orders.find(o => o.id === "one")).toMatchObject({ status: 4, canUndo: true });
    const response = await api.GET(new Request(`http://test/api/kitchen?date=${DAY}&focus=one`, { headers: { authorization: "Bearer kitchen" } }));
    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain("private@example");
  });
  it("marks a queued order ready directly and can undo to the original state", async () => {
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "ready" }, "kitchen", "kitchen");
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ status: 2, paymentStatus: "paid", dozens: 1 });
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "undo" }, "kitchen", "kitchen");
    expect((await db.doc("orders/one").get()).data()?.status).toBe(0);
  });
  it("keeps recording the start of preparation optional", async () => {
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "advance" }, "kitchen", "kitchen");
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "ready" }, "kitchen", "kitchen");
    expect((await db.doc("orders/one").get()).data()?.status).toBe(2);
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "undo" }, "kitchen", "kitchen");
    expect((await db.doc("orders/one").get()).data()?.status).toBe(1);
  });
  it("a double ready tap cannot deliver an order, even with a refreshed version", async () => {
    const input = { orderId: "one", version: await version(), action: "ready" as const };
    const results = await Promise.allSettled([changeKitchenOrder(input, "kitchen", "kitchen"), changeKitchenOrder(input, "kitchen", "kitchen")]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    await expect(changeKitchenOrder({ ...input, version: await version() }, "kitchen", "kitchen")).rejects.toThrow(/ya está listo/);
    expect((await db.doc("orders/one").get()).data()?.status).toBe(2);
  }, 20000);
  it("does not let ready bypass date or payment review, even for an administrator", async () => {
    for (const patch of [{ confirmedDate: null }, { paymentStatus: "pending" }, { balanceDueCents: 500 }]) {
      await db.doc("orders/one").set(fixture(patch));
      await expect(changeKitchenOrder({ orderId: "one", version: await version(), action: "ready", allowUnpaid: true }, "admin", "admin")).rejects.toThrow(/Revisa/);
      expect((await db.doc("orders/one").get()).data()?.status).toBe(0);
    }
  });
  it("confirms a date and explicitly releases unpaid preparation in one transaction", async () => {
    await db.doc("orders/one").update({ confirmedDate: null, paymentStatus: "pending" });
    const result = await changeKitchenOrder({ orderId: "one", version: await version(), action: "confirm", date: DAY, timeSlot: "morning", allowUnpaid: true }, "admin", "admin");
    expect(result).toMatchObject({ changed: true, dateChanged: true, to: 0 });
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ confirmedDate: DAY, confirmedTimeSlot: "morning", status: 0, paymentStatus: "pending" });
    expect((await loadKitchen(DAY, "kitchen", "kitchen")).orders[0]).toMatchObject({ stage: "queued", approved: true, paid: false });
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "ready" }, "kitchen", "kitchen");
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ status: 2, paymentStatus: "pending" });
    await expect(changeKitchenOrder({ orderId: "one", version: await version(), action: "advance" }, "kitchen", "kitchen")).rejects.toThrow(/pago pendiente/);
  });
  it("keeps unpaid preparation blocked unless explicitly authorized in confirmation", async () => {
    await db.doc("orders/one").update({ confirmedDate: null, paymentStatus: "pending" });
    const input = { orderId: "one", version: await version(), action: "confirm" as const, date: DAY };
    await expect(changeKitchenOrder({ ...input, allowUnpaid: true }, "kitchen", "kitchen")).rejects.toMatchObject({ status: 403 });
    await changeKitchenOrder(input, "admin", "admin");
    expect((await loadKitchen(DAY, "kitchen", "kitchen")).orders[0]).toMatchObject({ stage: "review", confirmed: true, approved: false });
  });
  it("does not commit a date when a combined unpaid release has invalid products", async () => {
    await db.doc("orders/one").update({ confirmedDate: null, paymentStatus: "pending", items: [{ productId: "new", name: "New product", unit: "unit", qty: 1 }] });
    await expect(changeKitchenOrder({ orderId: "one", version: await version(), action: "confirm", date: DAY, allowUnpaid: true }, "admin", "admin")).rejects.toThrow(/clasifica/);
    expect((await db.doc("orders/one").get()).data()?.confirmedDate).toBeNull();
    expect((await db.doc("kitchenOrders/one").get()).exists).toBe(false);
  });
  it("a combined confirmation still respects capacity under concurrent requests", async () => {
    const target = "2099-04-11";
    await db.doc("orders/one").update({ paymentStatus: "pending" });
    await db.doc("orders/two").set(fixture({ paymentStatus: "pending" }));
    await db.doc("config/store").set({ maxDozensPerDay: 1 });
    const inputs = await Promise.all(["one", "two"].map(async id => ({ orderId: id, version: await version(id), action: "confirm" as const, date: target, allowUnpaid: true })));
    const results = await Promise.allSettled(inputs.map(input => changeKitchenOrder(input, "admin", "admin")));
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect((await db.collection("kitchenOrders").get()).docs.filter(d => d.data().approvedSignature)).toHaveLength(1);
  }, 20000);
  it("invalidates unpaid authorization after edits, including already started orders", async () => {
    await db.doc("orders/one").update({ paymentStatus: "pending" });
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "confirm", date: DAY, allowUnpaid: true }, "admin", "admin");
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "advance" }, "kitchen", "kitchen");
    await db.doc("orders/one").update({ items: [{ productId: "cf", name: "Clásicas", unit: "dozen", qty: 2 }] });
    await expect(changeKitchenOrder({ orderId: "one", version: await version(), action: "ready" }, "kitchen", "kitchen")).rejects.toThrow(/Revisa/);
  });
  it("approves an already scheduled order without editing it or notifying the customer again", async () => {
    const ref = db.doc("orders/one");
    await ref.update({ paymentStatus: "pending", timeSlot: "morning", confirmedTimeSlot: "morning" });
    const before = (await ref.get()).data();
    const response = await api.POST(new Request("http://test/api/kitchen", {
      method: "POST", headers: { authorization: "Bearer admin", "content-type": "application/json" },
      body: JSON.stringify({ orderId: "one", version: await version(), action: "approve" }),
    }));
    expect(response.status).toBe(200);
    for (const [callback] of vi.mocked(after).mock.calls) if (typeof callback === "function") await callback();
    expect(sendEmail).not.toHaveBeenCalled();
    expect((await ref.get()).data()).toEqual(before);
    expect((await loadKitchen(DAY, "kitchen", "kitchen")).orders[0]).toMatchObject({ stage: "queued", approved: true, paymentPending: true });
  });
  it("notifies once for ready and once for a changed date, not for a release alone", async () => {
    const post = async (patch: object) => api.POST(new Request("http://test/api/kitchen", { method: "POST", headers: { authorization: "Bearer admin", "content-type": "application/json" }, body: JSON.stringify({ orderId: "one", version: await version(), ...patch }) }));
    await db.doc("orders/one").update({ confirmedDate: null, paymentStatus: "pending" });
    expect((await post({ action: "confirm", date: DAY, allowUnpaid: "yes" })).status).toBe(400);
    expect((await post({ action: "confirm", date: DAY })).status).toBe(200);
    expect((await post({ action: "confirm", date: DAY, allowUnpaid: true })).status).toBe(200);
    expect((await post({ action: "ready" })).status).toBe(200);
    expect((await post({ action: "ready" })).status).toBe(409);
    for (const [callback] of vi.mocked(after).mock.calls) if (typeof callback === "function") await callback();
    expect(dateConfirmedEmail).toHaveBeenCalledTimes(1);
    expect(statusChangeEmail).toHaveBeenCalledTimes(1);
    expect(statusChangeEmail).toHaveBeenCalledWith("TEST-KITCHEN", 2, "pickup", undefined, false, false);
    expect(sendEmail).toHaveBeenCalledTimes(2);
  });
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
  it("assigns and clears a slot without moving the date or quantities", async () => {
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "schedule", date: DAY, timeSlot: "morning" }, "admin", "admin");
    expect((await loadKitchen(DAY, "kitchen", "kitchen")).orders[0].timeSlot).toBe("morning");
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ timeSlot: "morning", confirmedTimeSlot: "morning", confirmedDate: DAY, dozens: 1 });
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "schedule", date: DAY, timeSlot: null }, "admin", "admin");
    expect((await loadKitchen(DAY, "kitchen", "kitchen")).orders[0].timeSlot).toBeNull();
  });
  it("records a staff-agreed exception without changing the public calendar", async () => {
    await db.doc("orders/one").update({ fulfillment: "delivery", confirmedDate: null });
    await db.doc("config/store").set({ deliveryDays: [] });
    await changeKitchenOrder({ orderId: "one", version: await version(), action: "schedule", date: DAY, timeSlot: "midday" }, "admin", "admin");
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ deliveryException: true, timeSlot: "midday" });
    expect((await db.doc("config/store").get()).data()).toEqual({ deliveryDays: [] });
  });
  it("does not let production staff change an order slot", async () => {
    await expect(changeKitchenOrder({ orderId: "one", version: await version(), action: "schedule", date: DAY, timeSlot: "morning" }, "kitchen", "kitchen")).rejects.toMatchObject({ status: 403 });
    expect((await db.doc("orders/one").get()).data()?.timeSlot).toBeUndefined();
  });

  it("really removes delivery exceptions and preserves unrelated store settings", async () => {
    await db.doc("config/store").set({ deliveryDays: [0, 6], deliveryExceptions: { [DAY]: true }, deliveryFeeCents: 1000 });
    const response = await configApi.POST(new Request("http://test/api/admin/config", { method: "POST", headers: { authorization: "Bearer admin", "content-type": "application/json" }, body: JSON.stringify({ deliveryExceptions: {} }) }));
    expect(response.status).toBe(200);
    expect((await db.doc("config/store").get()).data()).toMatchObject({ deliveryDays: [0, 6], deliveryExceptions: {}, deliveryFeeCents: 1000 });
  });
  it("does not let editors open delivery days", async () => {
    await db.doc("config/store").set({ deliveryDays: [0, 6] });
    await configApi.POST(new Request("http://test/api/admin/config", { method: "POST", headers: { authorization: "Bearer editor", "content-type": "application/json" }, body: JSON.stringify({ deliveryDays: [1, 2, 3] }) }));
    expect((await db.doc("config/store").get()).data()?.deliveryDays).toEqual([0, 6]);
  });
  it("saves zones and a complete delivery window without changing existing orders", async () => {
    await db.doc("orders/one").update({ fulfillment: "delivery", timeSlot: "morning", deliveryWindowStart: "09:00", deliveryWindowEnd: "12:00" });
    const post = (role: string, body: unknown) => configApi.POST(new Request("http://test/api/admin/config", { method: "POST", headers: { authorization: `Bearer ${role}`, "content-type": "application/json" }, body: JSON.stringify(body) }));
    const patch = { deliveryBoroughs: ["Brooklyn", "Manhattan"], deliveryWindowStart: "10:00", deliveryWindowEnd: "13:30" };
    expect((await post("admin", patch)).status).toBe(200);
    expect((await db.doc("config/store").get()).data()).toMatchObject(patch);
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ deliveryWindowStart: "09:00", deliveryWindowEnd: "12:00" });
    expect((await post("admin", { deliveryWindowStart: "15:00", deliveryWindowEnd: "12:00" })).status).toBe(400);
    expect((await post("admin", { deliveryBoroughs: ["Jersey City"] })).status).toBe(400);
    expect((await post("editor", { deliveryBoroughs: ["Queens"], deliveryWindowStart: "15:00", deliveryWindowEnd: "18:00" })).status).toBe(200);
    expect((await db.doc("config/store").get()).data()).toMatchObject(patch);
  });
  it("confirms the slot from the panel API and rejects unauthorized or invalid changes", async () => {
    const post = (role: string, patch: object) => scheduleApi.POST(new Request("http://test/api/orders/confirm-date", { method: "POST", headers: { authorization: `Bearer ${role}`, "content-type": "application/json" }, body: JSON.stringify({ orderId: "one", date: DAY, ...patch }) }));
    expect((await post("kitchen", { timeSlot: "morning" })).status).toBe(403);
    expect((await post("admin", { timeSlot: "night" })).status).toBe(400);
    expect((await post("admin", { timeSlot: "morning", date: "2099-02-30" })).status).toBe(400);
    expect((await post("admin", { timeSlot: "midday" })).status).toBe(200);
    expect((await db.doc("orders/one").get()).data()).toMatchObject({ timeSlot: "midday", confirmedTimeSlot: "midday" });
  });

});
