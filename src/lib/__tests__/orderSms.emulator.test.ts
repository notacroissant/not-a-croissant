import { beforeAll, beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { emulatorDb } from "./emulatorDb";
import { orderSmsConsent, SMS_CONSENT_VERSION } from "../smsConsent";
vi.mock("server-only", () => ({}));
const provider = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn() }));
vi.mock("twilio", () => ({ default: () => ({ messages: { create: provider.create }, messaging: { v1: { services: () => ({ usAppToPerson: { list: provider.list } }) } } }) }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("sms-delivery") }));
vi.mock("@/lib/guest", () => ({ guestLinkForEmail: async () => null }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const account = `AC${"a".repeat(32)}`, service = `MG${"b".repeat(32)}`, brand = `BN${"c".repeat(32)}`, sid = `SM${"d".repeat(32)}`;
let db: FirebaseFirestore.Firestore, sms: typeof import("../orderSms"), sequence = 0;
const order = () => ({ id: "order", orderNum: "TEST-SMS", userId: "customer", customerEmail: "test@example.test", customerPhone: "2125551234", createdAt: Date.now(), status: 0, paymentStatus: "pending", fulfillment: "pickup", totalCents: 3000, smsConsent: orderSmsConsent(true, "2125551234", "en", "/app/checkout", Date.now(), SMS_CONSENT_VERSION) });
beforeAll(async () => { if (enabled) { db = emulatorDb("sms-delivery"); sms = await import("../orderSms"); } });
beforeEach(async () => {
  if (!enabled) return;
  vi.stubEnv("TWILIO_SMS_ENABLED", "true"); vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("TWILIO_ACCOUNT_SID", account); vi.stubEnv("TWILIO_MESSAGING_SERVICE_SID", service); vi.stubEnv("TWILIO_BRAND_REGISTRATION_SID", brand);
  vi.stubEnv("TWILIO_AUTH_TOKEN", `test-only-token-${++sequence}`); vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.notacroissant.com");
  for (const name of ["orders", "smsDeliveries", "smsPreferences"]) { const rows = await db.collection(name).get(); await Promise.all(rows.docs.map(d => d.ref.delete())); }
  provider.list.mockReset().mockResolvedValue([{ accountSid: account, messagingServiceSid: service, brandRegistrationSid: brand, campaignStatus: "VERIFIED" }]);
  provider.create.mockReset().mockResolvedValue({ sid, status: "queued", errorCode: null });
  await db.doc("orders/order").set(order());
});
afterEach(() => { vi.unstubAllEnvs(); });
describe.skipIf(!enabled)("approved, consented order SMS", () => {
  it.each([["TWILIO_SMS_ENABLED", "false"], ["VERCEL_ENV", "preview"], ["TWILIO_AUTH_TOKEN", ""]])("never sends with %s=%s", async (key, value) => {
    vi.stubEnv(key, value); expect(await sms.sendOrderSms("order", "order-created")).toBe(false);
    expect(provider.create).not.toHaveBeenCalled(); expect(provider.list).not.toHaveBeenCalled();
  });
  it("does not send or queue when the campaign is still rejected", async () => {
    provider.list.mockResolvedValue([{ accountSid: account, messagingServiceSid: service, brandRegistrationSid: brand, campaignStatus: "FAILED" }]);
    expect(await sms.sendOrderSms("order", "order-created")).toBe(false);
    expect(provider.create).not.toHaveBeenCalled(); expect((await db.collection("smsDeliveries").get()).empty).toBe(true);
  });
  it.each(["no-consent", "old-version", "different-phone"])("requires current affirmative consent: %s", async variant => {
    const o = order(); if (variant === "no-consent") o.smsConsent = null;
    else if (variant === "old-version") o.smsConsent!.version = "order-sms-2026-10-04";
    else o.customerPhone = "6465551234";
    await db.doc("orders/order").set(o);
    expect(await sms.sendOrderSms("order", "order-created")).toBe(false); expect(provider.create).not.toHaveBeenCalled();
  });
  it("deduplicates concurrent events and includes the intended mobile and opt-out text", async () => {
    const results = await Promise.all([sms.sendOrderSms("order", "order-created"), sms.sendOrderSms("order", "order-created")]);
    expect(results.filter(Boolean)).toHaveLength(1); expect(provider.create).toHaveBeenCalledTimes(1);
    expect(provider.create).toHaveBeenCalledWith(expect.objectContaining({ to: "+12125551234", messagingServiceSid: service, body: expect.stringContaining("Reply STOP to unsubscribe, HELP for help."), statusCallback: expect.stringMatching(/^https:\/\/www\.notacroissant\.com\/api\/sms\/status\?delivery=[a-f0-9]{64}$/) }));
    expect((await db.collection("smsDeliveries").get()).docs[0].data()).toMatchObject({ status: "accepted", providerSid: sid });
  });
  it("suppresses an opted-out number on different order events", async () => {
    await db.doc(`smsPreferences/${sms.smsPhoneKey("+12125551234")}`).set({ optedOut: true }); await db.doc("orders/order").update({ status: 2 });
    expect(await sms.sendOrderSms("order", "status-2")).toBe(false); expect(provider.create).not.toHaveBeenCalled();
  });
  it("keeps a timeout unknown and never retries it blindly", async () => {
    provider.create.mockRejectedValue(new Error("timeout"));
    expect(await sms.sendOrderSms("order", "order-created")).toBe(false); expect(await sms.sendOrderSms("order", "order-created")).toBe(false);
    expect(provider.create).toHaveBeenCalledTimes(1); expect((await db.collection("smsDeliveries").get()).docs[0].data()).toMatchObject({ status: "unknown", providerSid: null });
  });
  it("does not replay old initial notifications as an activation backlog", async () => {
    await db.doc("orders/order").update({ createdAt: Date.now() - 25 * 3_600_000 });
    expect(await sms.sendOrderSms("order", "order-created")).toBe(false); expect(provider.create).not.toHaveBeenCalled();
  });
});
