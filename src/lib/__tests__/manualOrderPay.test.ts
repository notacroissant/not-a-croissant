import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Order } from "../types";
import { testOrderLinkCookie, testOrderLinkKey } from "./orderLinkTestSupport";
vi.mock("@/lib/email", () => ({ sendOrderVerificationCode: vi.fn() }));
const m = vi.hoisted(() => ({ order: {} as Order, latest: null as Order | null, active: true,
  cancel: vi.fn(), create: vi.fn(), discard: vi.fn(), update: vi.fn(), verify: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => ({
  doc: (path: string) => ({ path, get: async () => ({ data: () => ({ cardFeePct: 3 }) }) }),
  runTransaction: async (fn: (tx: unknown) => unknown) => fn({
    get: async (ref: { path: string }) => ({ data: () => ref.path.startsWith("orders/") ? m.latest || m.order : {} }),
    update: m.update,
  }),
}) }));
vi.mock("@/lib/manualOrderLink", () => ({
  manualOrderFromLink: m.verify,
  safeManualOrderLinkOrigin: (req: Request) => !req.headers.get("origin") || req.headers.get("origin") === "https://www.notacroissant.com",
  ManualLinkError: class extends Error { status = 403; },
}));
vi.mock("@/lib/manualLinkPolicy", () => ({ activeManualGrant: () => m.active }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "test", rateLimit: async () => ({ ok: true }) }));
vi.mock("@/lib/cancelPendingOrderIntent", () => ({ cancelPendingOrderIntent: m.cancel }));
vi.mock("@/lib/stripe", () => ({ stripe: { paymentIntents: { create: m.create, cancel: m.discard } } }));
import { POST } from "@/app/api/manual-order-pay/route";
import { manualPaymentBlocker } from "../manualOrderPaymentPolicy";
const request = (method = "card", extra = {}, verified = true) => new Request("https://www.notacroissant.com/api/manual-order-pay", {
  method: "POST", headers: { ...(verified ? { Cookie: testOrderLinkCookie("manual", m.order, "grant") } : {}), "Content-Type": "application/json", origin: "https://www.notacroissant.com" },
  body: JSON.stringify({ orderId: "one", token: "private", method, ...extra }),
});
afterEach(() => vi.unstubAllEnvs());
beforeEach(() => {
  vi.stubEnv("ORDER_LINK_VERIFICATION_SECRET", testOrderLinkKey);
  vi.clearAllMocks(); m.latest = null; m.active = true;
  m.order = { id: "one", orderNum: "NOT-ONE", source: "manual", userId: "manual", status: 0,
    fulfillment: "delivery", confirmedDate: "2026-11-26", customerPhone: "2125550100", customerEmail: "test@example.test",
    paymentMethod: "zelle", paymentStatus: "pending", totalCents: 3500, cardFeeCents: 0 } as Order;
  m.verify.mockImplementation(async () => ({ order: m.order, link: { hash: "grant" } }));
  m.cancel.mockResolvedValue(true); m.create.mockResolvedValue({ id: "pi_new", client_secret: "secret_new" }); m.discard.mockResolvedValue({ status: "canceled" });
});
it("creates a payment for the same order, ignoring client totals", async () => {
  const res = await POST(request("card", { totalCents: 1 }));
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ method: "card", totalCents: 3605, cardFeeCents: 105, clientSecret: "secret_new" });
  expect(m.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 3605, metadata: expect.objectContaining({ orderId: "one" }) }));
  expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ path: "orders/one" }), expect.objectContaining({ paymentStatus: "pending", stripePaymentIntentId: "pi_new" }));
});
it("cancels the old intent and removes the surcharge when switching to Zelle", async () => {
  Object.assign(m.order, { paymentMethod: "card", totalCents: 3605, cardFeeCents: 105, stripePaymentIntentId: "pi_old" });
  const res = await POST(request("zelle"));
  expect(m.cancel).toHaveBeenCalledWith("one", "pi_old");
  expect(await res.json()).toMatchObject({ totalCents: 3500, cardFeeCents: 0 });
  expect(m.update).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ stripePaymentIntentId: null, paymentMethod: "zelle" }));
  expect(m.create).not.toHaveBeenCalled();
});
it("does not add the card fee twice", async () => {
  Object.assign(m.order, { paymentMethod: "card", totalCents: 3605, cardFeeCents: 105, stripePaymentIntentId: "pi_old" });
  expect(await (await POST(request())).json()).toMatchObject({ totalCents: 3605, cardFeeCents: 105 });
});
it.each([{ paymentStatus: "paid" }, { paymentStatus: "refunded" }, { cancelledAt: 1 }, { status: 4 },
  { zelleProofUrl: "receipt" }, { zelleMarkedSentAt: 1 }, { chargedCents: 100 }, { balanceDueCents: 100 },
  { stripeInvoiceId: "in_open" }, { confirmedDate: null }, { customerPhone: "" }, { customerPhone: "abc" }, { userId: "someone" }])("blocks unsafe state %j", async patch => {
  Object.assign(m.order, patch); expect(manualPaymentBlocker(m.order)).not.toBeNull();
  expect((await POST(request())).status).toBe(409); expect(m.create).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
});
it("does not proceed when the previous payment is processing or paid", async () => {
  m.order.stripePaymentIntentId = "pi_old"; m.cancel.mockResolvedValue(false);
  expect((await POST(request())).status).toBe(409); expect(m.create).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
});
it.each([{ paymentStatus: "paid" }, { zelleProofUrl: "arrived" }, { totalCents: 5000 }, { stripePaymentIntentId: "pi_other" }, { confirmedDate: null }])("discards the unexposed intent if the order changes concurrently %j", async patch => {
  m.latest = { ...m.order, ...patch } as Order;
  const res = await POST(request()); expect(res.status).toBe(409);
  expect(await res.json()).not.toHaveProperty("clientSecret"); expect(m.discard).toHaveBeenCalledWith("pi_new"); expect(m.update).not.toHaveBeenCalled();
});
it("rechecks a revoked grant in the write transaction", async () => {
  m.active = false; expect((await POST(request())).status).toBe(409); expect(m.update).not.toHaveBeenCalled(); expect(m.discard).toHaveBeenCalledWith("pi_new");
});
it("does not expose a payment when Stripe fails", async () => {
  m.create.mockRejectedValue(new Error("unavailable")); expect((await POST(request())).status).toBe(502); expect(m.update).not.toHaveBeenCalled();
});
it("rejects missing private access before creating payment", async () => {
  const { ManualLinkError } = await import("@/lib/manualOrderLink"); m.verify.mockRejectedValue(new ManualLinkError("invalid"));
  expect((await POST(request())).status).toBe(403); expect(m.create).not.toHaveBeenCalled();
});

it("requires verification even when the tracking link is valid", async () => {
  const response = await POST(request("card", {}, false));
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({ code: "VERIFICATION_REQUIRED" });
  expect(m.create).not.toHaveBeenCalled();
  expect(m.cancel).not.toHaveBeenCalled();
  expect(m.update).not.toHaveBeenCalled();
});
