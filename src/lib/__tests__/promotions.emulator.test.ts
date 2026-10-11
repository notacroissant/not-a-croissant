import { beforeEach, describe, expect, it, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({ admin: true }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("promotions"), verifyAdmin: async () => auth.admin ? { uid: "admin" } : null }));
vi.mock("@/lib/audit", () => ({ auditLog: async () => {}, actorFrom: () => ({ uid: "admin" }) }));
import { GET } from "@/app/api/admin/promotions/route";
import { POST as save, GET as list, DELETE as remove } from "@/app/api/admin/coupons/route";
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const req = (path = "") => new Request(`http://test/api${path}`);
const post = (body: unknown) => save(new Request("http://test/api", { method: "POST", body: JSON.stringify(body) }));
const coupon = { code: "PROMO5", type: "fixed", value: 500, minCents: 0, usageLimit: 10, active: false };
beforeEach(async () => {
  auth.admin = true; if (!enabled) return;
  const db = emulatorDb("promotions");
  for (const c of ["orders", "coupons", "orderNotes"]) await db.recursiveDelete(db.collection(c));
});
describe.skipIf(!enabled)("promotion API access, completeness and history", () => {
  it("denies non-admin reads and all coupon writes", async () => {
    auth.admin = false;
    expect((await GET(req())).status).toBe(403); expect((await list(req())).status).toBe(403);
    expect((await post(coupon)).status).toBe(403); expect((await remove(req("?code=PROMO5"))).status).toBe(403);
  });
  it("paginates beyond 250 source orders even when the first page has no coupon", async () => {
    const db = emulatorDb("promotions"), batch = db.batch();
    for (let i = 0; i < 251; i++) batch.set(db.doc(`orders/o${String(i).padStart(4, "0")}`), { createdAt: 10, couponCode: i === 250 ? "PROMO5" : null, totalCents: 1000, paymentStatus: "paid", customerEmail: "secret@example.test", zelleProofUrl: "PRIVATE-RECEIPT", address: { line1: "PRIVATE-ADDRESS" } });
    await batch.commit();
    const first = await (await GET(req())).json(); expect(first.orders).toHaveLength(0); expect(first.scanned).toBe(250); expect(first.nextCursor).toBe("o0249");
    const response = await GET(req(`?cursor=${first.nextCursor}&asOf=${first.asOf}`));
    const last = await response.json(); expect(last.orders).toHaveLength(1); expect(last.nextCursor).toBeNull(); expect(last.orders[0].grossCents).toBe(1000);
    expect(JSON.stringify(last)).not.toMatch(/secret@example|PRIVATE-RECEIPT|PRIVATE-ADDRESS/);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("excludes test orders from private notes and deduplicates identity across guest/account", async () => {
    const db = emulatorDb("promotions");
    const base = { couponCode: "PROMO5", totalCents: 3000, createdAt: 100, paymentStatus: "paid" };
    await db.doc("orders/one").set({ ...base, customerEmail: " Person@Example.test ", userId: "guest_old" });
    await db.doc("orders/two").set({ ...base, customerEmail: "person@example.test", userId: "account_new" });
    await db.doc("orders/test").set(base); await db.doc("orderNotes/test").set({ note: "Pedido de prueba: no preparar" });
    const result = await (await GET(req())).json();
    expect(result.excluded).toBe(1); expect(result.orders).toHaveLength(2); expect(result.orders[0].identity).toBe(result.orders[1].identity);
    expect(JSON.stringify(result)).not.toContain("no preparar");
  });
  it.each(["?cursor=a/b", "?asOf=NaN", "?asOf=-1", "?asOf=9999999999999999"])("rejects invalid pagination %s", async query => { expect((await GET(req(query))).status).toBe(400); });
  it("lists more than 200 codes without silently dropping campaigns", async () => {
    const db = emulatorDb("promotions"), batch = db.batch();
    for (let i = 0; i < 201; i++) batch.set(db.doc(`coupons/C${String(i).padStart(4, "0")}`), coupon);
    await batch.commit();
    const first = await (await list(req())).json(); expect(first.coupons).toHaveLength(200);
    const last = await (await list(req(`?cursor=${first.nextCursor}`))).json(); expect(last.coupons).toHaveLength(1); expect(last.nextCursor).toBeNull();
  });
  it("preserves history even after an unpaid cancellation released the usage counter", async () => {
    const db = emulatorDb("promotions"); await post(coupon);
    await db.doc("orders/cancelled").set({ couponCode: "PROMO5", paymentStatus: "pending", cancelledAt: 10 });
    expect((await remove(req("?code=PROMO5"))).status).toBe(409);
    await db.doc("coupons/PROMO5").delete();
    expect((await post({ ...coupon, createOnly: true })).status).toBe(409);
  });
  it("never removes a retired group restriction or activates it through an old form", async () => {
    const db = emulatorDb("promotions");
    await db.doc("coupons/LEGACY").set({ ...coupon, memberGroupId: "old-group", active: true, usedCount: 7 });
    expect((await post({ ...coupon, code: "LEGACY", memberGroupId: "", active: true })).status).toBe(409);
    expect((await post({ ...coupon, code: "LEGACY", memberGroupId: "", active: false, value: 999 })).status).toBe(200);
    expect((await db.doc("coupons/LEGACY").get()).data()).toMatchObject({ memberGroupId: "old-group", active: false, value: 500, usedCount: 7 });
    expect((await post({ ...coupon, memberGroupId: "new-group" })).status).toBe(409);
  });
  it("saves a capped, paused promo without letting the caller set its usage counter", async () => {
    expect((await post({ ...coupon, type: "percent", value: 20, maxDiscountCents: 500, usedCount: 99, notes: "Test campaign" })).status).toBe(200);
    expect((await emulatorDb("promotions").doc("coupons/PROMO5").get()).data()).toMatchObject({ usedCount: 0, active: false, maxDiscountCents: 500, notes: "Test campaign" });
    expect((await post({ ...coupon, maxDiscountCents: -1 })).status).toBe(400);
  });
});
