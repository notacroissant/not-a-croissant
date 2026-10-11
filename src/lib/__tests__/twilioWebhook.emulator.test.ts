import { beforeAll, beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import twilio from "twilio";
import { emulatorDb } from "./emulatorDb";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("sms-webhook") }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const account = `AC${"a".repeat(32)}`, service = `MG${"b".repeat(32)}`, token = "test-only-auth-token", base = "https://www.notacroissant.com", phone = "+12125551234", sid = `SM${"c".repeat(32)}`, id = "d".repeat(64);
let db: FirebaseFirestore.Firestore, inbound: typeof import("@/app/api/sms/incoming/route").POST, status: typeof import("@/app/api/sms/status/route").POST, sms: typeof import("../orderSms");
const signed = (path: string, params: Record<string, string>, signature?: string) => new Request(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": signature ?? twilio.getExpectedTwilioSignature(token, `${base}${path}`, params) }, body: new URLSearchParams(params).toString() });
beforeAll(async () => { if (enabled) { db = emulatorDb("sms-webhook"); inbound = (await import("@/app/api/sms/incoming/route")).POST; status = (await import("@/app/api/sms/status/route")).POST; sms = await import("../orderSms"); } });
beforeEach(async () => {
  if (!enabled) return;
  vi.stubEnv("TWILIO_ACCOUNT_SID", account); vi.stubEnv("TWILIO_MESSAGING_SERVICE_SID", service); vi.stubEnv("TWILIO_AUTH_TOKEN", token); vi.stubEnv("NEXT_PUBLIC_SITE_URL", base);
  for (const name of ["smsPreferences", "smsInboundEvents", "smsDeliveries"]) { const rows = await db.collection(name).get(); await Promise.all(rows.docs.map(d => d.ref.delete())); }
});
afterEach(() => vi.unstubAllEnvs());
describe.skipIf(!enabled)("signed Twilio callbacks", () => {
  it("ignores forged callbacks before touching preferences", async () => {
    const response = await inbound(signed("/api/sms/incoming", { AccountSid: account, MessagingServiceSid: service, From: phone, MessageSid: sid, OptOutType: "STOP" }, "forged"));
    expect(response.status).toBe(403); expect((await db.collection("smsPreferences").get()).empty).toBe(true);
  });
  it("records STOP and START once per message, including future provider parameters", async () => {
    const params = { AccountSid: account, MessagingServiceSid: service, From: phone, MessageSid: sid, OptOutType: "STOP", FutureTwilioParameter: "signed" };
    expect((await inbound(signed("/api/sms/incoming", params))).status).toBe(200);
    const preference = db.doc(`smsPreferences/${sms.smsPhoneKey(phone)}`); expect((await preference.get()).data()?.optedOut).toBe(true);
    await inbound(signed("/api/sms/incoming", { ...params, MessageSid: `SM${"e".repeat(32)}`, OptOutType: "START" }));
    expect((await preference.get()).data()?.optedOut).toBe(false); await inbound(signed("/api/sms/incoming", params)); expect((await preference.get()).data()?.optedOut).toBe(false);
  });
  it("avoids duplicate HELP after Twilio has handled it", async () => {
    const params = { AccountSid: account, MessagingServiceSid: service, From: phone, MessageSid: sid, Body: "HELP", OptOutType: "HELP" };
    expect(await (await inbound(signed("/api/sms/incoming", params))).text()).not.toContain("<Message>");
    const { OptOutType: _, ...basic } = params; expect(await (await inbound(signed("/api/sms/incoming", basic))).text()).toContain("hola@notacroissant.com");
  });
  it("tracks delivery without downgrading a late callback", async () => {
    const ref = db.doc(`smsDeliveries/${id}`); await ref.set({ phone, status: "unknown", providerSid: null });
    const path = `/api/sms/status?delivery=${id}`, params = { AccountSid: account, To: phone, MessageSid: sid, MessageStatus: "delivered" };
    expect((await status(signed(path, params))).status).toBe(204); await status(signed(path, { ...params, MessageStatus: "sent" }));
    expect((await ref.get()).data()).toMatchObject({ status: "delivered", providerSid: sid }); expect((await status(signed(path, { ...params, MessageStatus: "__proto__" }))).status).toBe(400);
  });
});
