import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("whatsapp-customer"), verifyAdmin: async (auth: string | null) => auth === "Bearer admin" ? { uid: "staff" } : null }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: async () => ({ ok: true }) }));
vi.mock("@/lib/audit", () => ({ auditLog: vi.fn(), actorFrom: (actor: unknown) => actor }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST, id = "a".repeat(64), phone = "+12125556789";
let db: FirebaseFirestore.Firestore, context: typeof import("../whatsappCustomerServer").whatsappCustomerContext, route: typeof import("@/app/api/admin/whatsapp/customer/route");
const order = (uid: string, number = "(212) 555-6789", extra = {}) => ({ userId: uid, customerName: uid, customerEmail: `${uid}@example.test`, customerPhone: number, orderNum: `NAC-${uid}`, items: [], createdAt: 100, status: 0, totalCents: 3000, paymentStatus: "pending", guestToken: "must-not-leave-server", ...extra });
const request = (method = "GET", body?: unknown, auth = "Bearer admin") => new Request(`https://example.test/api/admin/whatsapp/customer?thread=${id}`, { method, headers: { Authorization: auth, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
beforeAll(async () => { if (!enabled) return; db = emulatorDb("whatsapp-customer"); context = (await import("../whatsappCustomerServer")).whatsappCustomerContext; route = await import("@/app/api/admin/whatsapp/customer/route"); });
beforeEach(async () => { if (!enabled) return; for (const collection of ["orders", "users", "customerMeta", "whatsappThreads"]) await db.recursiveDelete(db.collection(collection)); await db.doc(`whatsappThreads/${id}`).set({ phone }); });

describe.skipIf(!enabled)("WhatsApp customer lookup with real Firestore queries", () => {
  it("finds the profile and older orders outside the loaded feed with projected staff data", async () => {
    await Promise.all([
      db.doc("orders/current").set(order("one")),
      db.doc("orders/older").set(order("one", "+12125550000", { createdAt: 50, status: 4, paymentStatus: "paid", balanceDueCents: 500 })),
      db.doc("orders/unrelated").set(order("two", "+342125556789")),
      db.doc("users/one").set({ name: "Valen", phone, role: "customer", locale: "es", email: "valen@example.test", secret: "must-not-leave-server" }),
      db.doc("customerMeta/one").set({ note: "Recoge por la tarde", badges: ["frecuente"] }),
    ]);
    const response = await route.GET(request()), result = await response.json();
    expect(response.status).toBe(200); expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(result.selection).toBe("automatic"); expect(result.profile.name).toBe("Valen"); expect(result.profile.note).toBe("Recoge por la tarde");
    expect(result.orders.map((o: { id: string }) => o.id)).toEqual(["current", "older"]);
    expect(result.summary).toEqual({ count: 2, active: 1, dueCents: 3500 });
    expect(JSON.stringify(result)).not.toContain("must-not-leave-server");
    expect((await db.doc(`whatsappThreads/${id}`).get()).data()?.orderId).toBeUndefined();
  });
  it("keeps shared phone profiles separate and persists only a validated explicit selection", async () => {
    await Promise.all([db.doc("orders/one").set(order("one")), db.doc("orders/two").set(order("two")), db.doc("orders/third").set(order("third", "+12125550000"))]);
    const ambiguous = await context({ phone });
    expect(ambiguous.candidates).toHaveLength(2); expect(ambiguous.profile).toBeNull(); expect(ambiguous.orders).toEqual([]);
    expect((await route.POST(request("POST", { threadId: id, key: "third", known: "third" }))).status).toBe(409);
    expect((await route.POST(request("POST", { threadId: id, key: "two" }))).status).toBe(200);
    const selected = await (await route.GET(request())).json();
    expect(selected.selection).toBe("confirmed"); expect(selected.selectedKey).toBe("two"); expect(selected.orders.map((o: { id: string }) => o.id)).toEqual(["two"]);
    expect((await db.doc(`whatsappThreads/${id}`).get()).data()?.orderId).toBeUndefined();
  });
  it("validates canonical indexes and client hints against the complete raw number", async () => {
    await Promise.all([
      db.doc("orders/legacy").set(order("one", "+1 (212).555.6789")),
      db.doc("orders/forged").set(order("other", "+342125556789", { customerPhoneE164: phone })),
    ]);
    const result = await context({ phone }, ["legacy", "forged", "../users/other"]);
    expect(result.candidates.map(c => c.key)).toEqual(["one"]); expect(result.orders.map(o => o.id)).toEqual(["legacy"]);
    const missing = await context({ phone: "+12125550000", customerKey: "one" }, ["legacy"]);
    expect(missing.profile).toBeNull(); expect(missing.orders).toEqual([]);
  });
  it("uses the existing manual customer key without combining every manual order", async () => {
    await Promise.all([
      db.doc("orders/manual-one").set(order("manual", phone, { customerEmail: "cafe@example.test" })),
      db.doc("orders/manual-old").set(order("manual", "+12125550000", { customerEmail: "cafe@example.test", createdAt: 10 })),
      db.doc("orders/manual-other").set(order("manual", "+12125550001", { customerEmail: "other@example.test" })),
    ]);
    const result = await context({ phone });
    expect(result.selectedKey).toBe("manual:cafe@example.test"); expect(result.profile?.kind).toBe("manual"); expect(result.orders.map(o => o.id)).toEqual(["manual-one", "manual-old"]);
  });
  it("requires admin access for reading or selecting profiles", async () => {
    expect((await route.GET(request("GET", undefined, "Bearer customer"))).status).toBe(403);
    expect((await route.POST(request("POST", { threadId: id, key: "one" }, "Bearer customer"))).status).toBe(403);
  });
  it("uses the persisted linked order before phone matches or a stale selected profile", async () => {
    await Promise.all([
      db.doc("orders/linked").set(order("linked-customer", "+12125550000")),
      db.doc("orders/linked-old").set(order("linked-customer", "", { createdAt: 1 })),
      db.doc("orders/phone-match").set(order("phone-customer")),
      db.doc("users/linked-customer").set({ name: "Linked customer", email: "linked@example.test", role: "customer" }),
      db.doc("customerMeta/linked-customer").set({ note: "Nota del cliente vinculado" }),
      db.doc(`whatsappThreads/${id}`).update({ orderId: "linked", customerKey: "phone-customer" }),
    ]);
    const result = await (await route.GET(request())).json();
    expect(result.selection).toBe("linked_order"); expect(result.linkedOrder).toEqual({ id: "linked", orderNum: "NAC-linked-customer" });
    expect(result.candidates).toHaveLength(1); expect(result.profile).toMatchObject({ key: "linked-customer", email: "linked@example.test", phone: "+12125550000", note: "Nota del cliente vinculado" });
    expect(result.phone).toBe(phone); expect(result.orders.map((o: { id: string }) => o.id)).toEqual(["linked", "linked-old"]);
    expect(JSON.stringify(result)).not.toContain("must-not-leave-server");
    expect((await route.POST(request("POST", { threadId: id, key: "phone-customer" }))).status).toBe(409);
    // Relinking uses the new association, rather than retaining the old profile.
    await db.doc(`whatsappThreads/${id}`).update({ orderId: "phone-match" });
    expect((await (await route.GET(request())).json()).profile.key).toBe("phone-customer");
  });
  it.each(["guest_missing", "manual"])("falls back to the linked %s order contact when there is no user account", async uid => {
    await Promise.all([
      db.doc("orders/linked").set(order(uid, "", { customerName: "Valen", customerEmail: "valen@example.test" })),
      db.doc("orders/linked-old").set(order(uid, "+12125550000", { customerEmail: "valen@example.test", createdAt: 1 })),
      db.doc(`whatsappThreads/${id}`).update({ orderId: "linked" }),
    ]);
    const result = await (await route.GET(request())).json();
    expect(result.selection).toBe("linked_order"); expect(result.profile).toMatchObject({ name: "Valen", email: "valen@example.test", phone: "", kind: uid === "manual" ? "manual" : "guest" });
    expect(result.orders).toHaveLength(2); expect((await db.collection("users").get()).empty).toBe(true);
    expect((await db.doc("orders/linked").get()).data()?.customerPhone).toBe("");
  });
  it("shows incomplete legacy order data without inventing email or combining name-only customers", async () => {
    const data = order("manual", "", { customerName: "Valen", customerEmail: "" });
    await Promise.all([db.doc("orders/linked").set(data), db.doc("orders/same-name").set(data)]);
    const result = await context({ phone: "", orderId: "linked" });
    expect(result.profile).toMatchObject({ name: "Valen", email: "", kind: "order" });
    expect(result.orders.map(o => o.id)).toEqual(["linked"]);
  });
  it("does not use an order ID from query hints as a trusted link or retain a missing order", async () => {
    await db.doc("orders/other").set(order("other", "+12125550000"));
    const forged = new Request(`${request().url}&orderId=other&known=other`, { headers: { Authorization: "Bearer admin" } });
    expect((await (await route.GET(forged)).json()).profile).toBeNull();
    await db.doc(`whatsappThreads/${id}`).update({ orderId: "missing", customerKey: "other" });
    const missing = await (await route.GET(request())).json();
    expect(missing.profile).toBeNull(); expect(missing.orders).toEqual([]); expect(missing.linkedOrder).toBeUndefined();
  });
});
