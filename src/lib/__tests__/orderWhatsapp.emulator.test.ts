import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import twilio from "twilio";
import { emulatorDb } from "./emulatorDb";
import { WHATSAPP_ACCOUNT, WHATSAPP_SENDER, whatsappTemplates } from "../whatsappTemplates";
import { orderWhatsappConsent, WHATSAPP_CONSENT_VERSION } from "../whatsappConsent";
import type { Order } from "../types";
vi.mock("server-only", () => ({}));
const external = vi.hoisted(() => ({ create: vi.fn(), fetch: vi.fn(), push: vi.fn() }));
vi.mock("twilio", async original => { const actual = await original<{ default: typeof twilio }>(); return { ...actual, default: Object.assign(() => ({ messages: { create: external.create } }), actual.default) }; });
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("wa-orders"), verifyBearer: async () => ({ uid: "test-admin" }) }));
vi.mock("@/lib/guest", () => ({ guestLinkForEmail: async () => null }));
vi.mock("@/lib/push", () => ({ sendAdminPush: external.push }));
vi.mock("@/lib/audit", () => ({ auditLog: vi.fn(), actorFrom: (a: unknown) => a }));
vi.mock("@/lib/paymentPush", () => ({ notifyAdminPayment: vi.fn() }));
vi.mock("@/lib/orderEmailEvents", () => ({ queueOrderEmail: vi.fn(), dispatchOrderEmail: vi.fn() }));
vi.mock("@/lib/referralServer", () => ({ prepareFirstPayment: async () => () => {} }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST, phone = "+12125550123", base = "https://www.notacroissant.com", token = "test-only-token";
let db: FirebaseFirestore.Firestore, api: typeof import("../orderWhatsapp"), inbox: typeof import("../whatsappInbox"), callback: typeof import("@/app/api/whatsapp/status/route").POST;
let epoch: number;
beforeAll(async () => { if (!enabled) return; db = emulatorDb("wa-orders"); api = await import("../orderWhatsapp"); inbox = await import("../whatsappInbox"); callback = (await import("@/app/api/whatsapp/status/route")).POST; });
beforeEach(async () => {
  if (!enabled) return;
  epoch = Date.now() - 60000;
  vi.stubEnv("VERCEL_ENV", "production"); vi.stubEnv("TWILIO_ACCOUNT_SID", WHATSAPP_ACCOUNT); vi.stubEnv("TWILIO_AUTH_TOKEN", token);
  vi.stubEnv("TWILIO_WHATSAPP_FROM", WHATSAPP_SENDER); vi.stubEnv("TWILIO_WHATSAPP_ENABLED", "true"); vi.stubEnv("TWILIO_WHATSAPP_ORDERS_ENABLED", "true");
  vi.stubEnv("TWILIO_WHATSAPP_ORDERS_ACTIVATED_AT", new Date(epoch).toISOString()); vi.stubEnv("NEXT_PUBLIC_SITE_URL", base);
  vi.stubGlobal("fetch", external.fetch);
  external.create.mockReset().mockResolvedValue({ sid: `SM${"d".repeat(32)}`, status: "queued", errorCode: null });
  external.fetch.mockReset().mockImplementation(async (url: string) => {
    const sid = url.match(/HX[0-9a-f]{32}/)![0];
    for (const [kind, versions] of Object.entries(whatsappTemplates)) for (const [language, t] of Object.entries(versions)) if (t.sid === sid) return { ok: true, json: async () => url.endsWith("ApprovalRequests") ? { whatsapp: { status: "approved", category: "UTILITY" } } : { account_sid: WHATSAPP_ACCOUNT, sid, language, friendly_name: `not_${kind}_${language}_v1`, types: { "twilio/text": { body: t.body } } } };
    throw new Error("Unexpected network access");
  });
  for (const name of ["orders", "whatsappOrderEvents", "whatsappThreads", "whatsappPreferences"]) await db.recursiveDelete(db.collection(name));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
function order(patch: Partial<Order> = {}): Order {
  return { id: "test-order", orderNum: "NOT-1042", customerName: "Alex", customerEmail: "alex@example.invalid", customerPhone: phone, userId: "test", locale: "en",
    items: [], totalCents: 3600, status: 0, fulfillment: "pickup", pickupDate: "2026-11-05", confirmedDate: null, dateConfirmedAt: null, paymentStatus: "pending", paymentMethod: "zelle", createdAt: Date.now(),
    notificationChannel: "whatsapp", whatsappAutomationEpoch: epoch, whatsappConsent: orderWhatsappConsent(true, phone, "es", "/app/checkout", Date.now(), WHATSAPP_CONSENT_VERSION), ...patch } as Order;
}
async function create(o = order()) { await db.runTransaction(async tx => { tx.create(db.doc(`orders/${o.id}`), o); api.queueOrderWhatsapp(tx, null, o); }); return o; }
async function change(patch: Partial<Order>) {
  await db.runTransaction(async tx => { const ref = db.doc("orders/test-order"), before = { ...(await tx.get(ref)).data(), id: ref.id } as Order; tx.update(ref, patch); api.queueOrderWhatsapp(tx, before, { ...before, ...patch }); });
}
async function rows() { return (await db.collection("whatsappOrderEvents").get()).docs; }
async function notify() { await api.dispatchOrderWhatsapp("test-order"); }
function signed(path: string, params: Record<string, string>, signature?: string) {
  return new Request(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": signature ?? twilio.getExpectedTwilioSignature(token, `${base}${path}`, params) }, body: new URLSearchParams(params).toString() });
}
describe.skipIf(!enabled)("transactional WhatsApp order notifications (no live services)", () => {
  it("uses the order language, creates the conversation, and sends once under concurrency", async () => {
    await create(); await Promise.all([notify(), notify(), notify()]);
    expect(external.create).toHaveBeenCalledTimes(1);
    expect(external.create.mock.calls[0][0].contentSid).toBe(whatsappTemplates.order_received.en.sid);
    const thread = (await db.collection("whatsappThreads").get()).docs[0];
    const msg = (await thread.ref.collection("messages").get()).docs[0].data();
    expect(msg).toMatchObject({ automatic: true, senderName: "NOT · Automático", orderNum: "NOT-1042", status: "queued" });
    expect(thread.data()).toMatchObject({ lastInboundAt: 0, unread: 0, sendingId: null });
    expect(msg.body).toContain("still pending confirmation");
  });
  it("does not queue when disabled, without consent, on SMS, or for pre-activation orders", async () => {
    for (const [i, patch] of [{ whatsappConsent: null }, { notificationChannel: "sms" as const }, { createdAt: epoch - 1 }, { whatsappAutomationEpoch: null }].entries()) await create(order({ ...patch, id: `old-${i}` }));
    vi.stubEnv("TWILIO_WHATSAPP_ORDERS_ENABLED", "false"); await create();
    expect(await rows()).toHaveLength(0); await notify(); expect(external.create).not.toHaveBeenCalled();
    vi.stubEnv("TWILIO_WHATSAPP_ORDERS_ENABLED", "true"); await change({ confirmedDate: "2026-11-05", dateConfirmedAt: Date.now(), whatsappAutomationEpoch: null });
    expect(await rows()).toHaveLength(0);
  });
  it("requires every template to remain approved and Utility", async () => {
    await create(); external.fetch.mockResolvedValue({ ok: true, json: async () => ({ whatsapp: { status: "pending", category: "UTILITY" } }) });
    await notify(); expect(external.create).not.toHaveBeenCalled(); expect((await rows())[0].data().blockedReason).toBeTruthy();
  });
  it("restricts a pilot to the explicitly configured test recipient and fails closed on invalid numbers", async () => {
    vi.stubEnv("TWILIO_WHATSAPP_ORDERS_TEST_TO", "+12125550124"); await create(); expect(await rows()).toHaveLength(0);
    vi.stubEnv("TWILIO_WHATSAPP_ORDERS_TEST_TO", "invalid"); await create(order({ id: "invalid-test" })); expect(await rows()).toHaveLength(0);
    vi.stubEnv("TWILIO_WHATSAPP_ORDERS_TEST_TO", phone); await create(order({ id: "authorized-test" })); expect(await rows()).toHaveLength(1);
  });
  it("queues confirmed dates and pickup readiness, never a requested time or a second same-date message", async () => {
    await create(); await change({ timeSlot: "morning", confirmedDate: "2026-11-05", dateConfirmedAt: Date.now() }); await notify();
    expect(external.create).toHaveBeenCalledTimes(1);
    const sent = external.create.mock.calls[0][0]; expect(sent.contentSid).toBe(whatsappTemplates.date_confirmed.en.sid);
    expect(JSON.parse(sent.contentVariables)["3"]).not.toContain("Morning"); expect(JSON.parse(sent.contentVariables)["4"]).toBe("Pickup");
    await change({ confirmedDate: "2026-11-06" }); await change({ confirmedDate: "2026-11-05" }); await notify();
    expect(external.create).toHaveBeenCalledTimes(1);
    await change({ status: 2 }); await notify(); expect(external.create).toHaveBeenCalledTimes(2);
    await change({ status: 1 }); await change({ status: 2 }); await notify(); expect(external.create).toHaveBeenCalledTimes(2);
  });
  it("keeps receipt acceptance separate from bank verification and rejects partial balances", async () => {
    await create(); await change({ zelleProofUrl: "test", zelleOrderConfirmedAt: Date.now() });
    expect((await rows()).some(r => r.data().kind === "payment_received")).toBe(false);
    await change({ paymentStatus: "paid", paidAt: Date.now(), paidAtSource: "manual", balanceDueCents: 100 });
    expect((await rows()).some(r => r.data().kind === "payment_received")).toBe(false);
    await change({ paymentStatus: "pending" });
    await change({ paymentStatus: "paid", balanceDueCents: 0, whatsappBankVerifiedAt: Date.now() }); await notify();
    expect(external.create).toHaveBeenCalledTimes(1); expect(external.create.mock.calls[0][0].contentSid).toBe(whatsappTemplates.payment_received.en.sid);
  });
  it("dispatches delivery only in its actual delivery transition", async () => {
    await create(order({ fulfillment: "delivery", locale: "es" })); await change({ confirmedDate: "2026-11-05", dateConfirmedAt: Date.now() }); await notify(); external.create.mockClear();
    await change({ status: 2 }); await notify(); expect(external.create).not.toHaveBeenCalled();
    await change({ status: 3 }); await notify(); expect(external.create.mock.calls[0][0].contentSid).toBe(whatsappTemplates.out_for_delivery.es.sid);
  });
  it.each(["SM", "MM"])("never resends timeouts, and signed %s callbacks reconcile history without regressions", async prefix => {
    await create(); external.create.mockRejectedValueOnce(new Error("timeout")); await notify(); await notify(); await api.dispatchPendingWhatsapp();
    expect(external.create).toHaveBeenCalledTimes(1); const event = (await rows())[0]; expect(event.data().status).toBe("unknown");
    const { threadId, messageId } = event.data(), path = `/api/whatsapp/status?thread=${threadId}&message=${messageId}`;
    const params = { AccountSid: WHATSAPP_ACCOUNT, From: WHATSAPP_SENDER, To: `whatsapp:${phone}`, MessageSid: `${prefix}${"d".repeat(32)}`, MessageStatus: "delivered" };
    expect((await callback(signed(path, params, "forged"))).status).toBe(403);
    await callback(signed(path, params)); await callback(signed(path, params)); await callback(signed(path, { ...params, MessageStatus: "sent" }));
    const msg = (await db.doc(`whatsappThreads/${threadId}/messages/${messageId}`).get()).data()!;
    expect(msg.status).toBe("delivered"); expect(msg.statusHistory.filter((h: { source: string }) => h.source === "twilio-callback")).toHaveLength(2);
    expect((await event.ref.get()).data()?.status).toBe("delivered"); expect((await db.doc(`whatsappThreads/${threadId}`).get()).data()?.sendingId).toBeNull();
  });
  it("retains definite errors and honors an inbound opt-out independently of SMS", async () => {
    await create(); external.create.mockRejectedValueOnce({ status: 400, code: 63016 }); await notify(); await notify();
    expect(external.create).toHaveBeenCalledTimes(1); expect((await rows())[0].data()).toMatchObject({ status: "failed", errorCode: 63016 });
    await inbox.saveIncomingWhatsapp(new URLSearchParams({ From: `whatsapp:${phone}`, To: WHATSAPP_SENDER, MessageSid: `SM${"c".repeat(32)}`, Body: "BAJA" }));
    await change({ confirmedDate: "2026-11-05", dateConfirmedAt: Date.now() }); await notify();
    expect(external.create).toHaveBeenCalledTimes(1); expect((await rows()).find(r => r.data().kind === "date_confirmed")?.data().status).toBe("opted-out");
  });
  it("supersedes a changed phone without sending", async () => {
    await create(); await db.doc("orders/test-order").update({ customerPhone: "+12125550124" }); await notify();
    expect(external.create).not.toHaveBeenCalled(); expect((await rows())[0].data().status).toBe("superseded");
  });
  it.each(["cancelled", "expired"])("discards %s events without sending", async kind => {
    await create();
    if (kind === "cancelled") await db.doc("orders/test-order").update({ cancelledAt: Date.now() });
    else await (await rows())[0].ref.update({ createdAt: Date.now() - 86400001 });
    await notify(); expect(external.create).not.toHaveBeenCalled(); expect((await rows())[0].data().status).toBe("superseded");
  });
  it("waits for actual bank verification even when a generic edit already marked the order paid", async () => {
    await create(); await change({ paymentStatus: "paid", paidAt: Date.now(), paidAtSource: "manual" }); await notify();
    expect(external.create).not.toHaveBeenCalled();
    await change({ whatsappBankVerifiedAt: Date.now() }); await notify();
    expect(external.create).toHaveBeenCalledTimes(1); expect(external.create.mock.calls[0][0].contentSid).toBe(whatsappTemplates.payment_received.en.sid);
  });
  it("requires the real admin bank-verification endpoint, including an order already marked paid", async () => {
    await create(); await change({ paymentStatus: "paid", paidAt: Date.now(), paidAtSource: "manual" });
    await db.doc("users/test-admin").set({ role: "admin" });
    const verify = (await import("@/app/api/orders/verify-payment/route")).POST;
    const req = (bankConfirmed: boolean) => new Request(`${base}/api/orders/verify-payment`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: "test-order", paid: true, bankConfirmed, expectedTotalCents: 3600, proofRevision: null }) });
    expect((await verify(req(false))).status).toBe(400); expect(external.create).not.toHaveBeenCalled();
    expect((await verify(req(true))).status).toBe(200); expect((await verify(req(true))).status).toBe(200);
    expect(external.create).toHaveBeenCalledTimes(1); expect(external.create.mock.calls[0][0].contentSid).toBe(whatsappTemplates.payment_received.en.sid);
    expect((await db.doc("orders/test-order").get()).data()?.whatsappBankVerifiedAt).toBeGreaterThan(0);
  });
  it("keeps an earlier signed failure callback when the provider response arrives late", async () => {
    await create();
    external.create.mockImplementationOnce(async input => {
      const path = input.statusCallback.slice(base.length);
      await callback(signed(path, { AccountSid: WHATSAPP_ACCOUNT, From: WHATSAPP_SENDER, To: `whatsapp:${phone}`, MessageSid: `SM${"d".repeat(32)}`, MessageStatus: "undelivered", ErrorCode: "63016" }));
      return { sid: `SM${"d".repeat(32)}`, status: "queued", errorCode: null };
    });
    await notify(); expect((await rows())[0].data()).toMatchObject({ status: "undelivered", errorCode: 63016 });
  });
});
