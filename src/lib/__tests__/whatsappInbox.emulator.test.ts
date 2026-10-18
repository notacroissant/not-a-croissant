import { beforeAll, beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import twilio from "twilio";
import { emulatorDb } from "./emulatorDb";
vi.mock("server-only", () => ({}));
const external = vi.hoisted(() => ({ create: vi.fn(), push: vi.fn() }));
vi.mock("twilio", async original => { const actual = await original<{ default: typeof twilio }>(); const factory = Object.assign(() => ({ messages: { create: external.create } }), actual.default); return { ...actual, default: factory }; });
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("whatsapp-inbox"), verifyAdmin: async (auth: string | null) => auth === "Bearer admin" ? { uid: "admin", name: "Will" } : null }));
vi.mock("@/lib/push", () => ({ sendAdminPush: external.push }));
vi.mock("@/lib/audit", () => ({ auditLog: vi.fn(), actorFrom: (a: unknown) => a }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
const account = `AC${"a".repeat(32)}`, sender = "whatsapp:+12125551234", phone = "whatsapp:+12125556789", sid = `SM${"c".repeat(32)}`, token = "test-only-token", base = "https://www.notacroissant.com";
let db: FirebaseFirestore.Firestore, inbox: typeof import("../whatsappInbox"), incoming: typeof import("@/app/api/whatsapp/incoming/route").POST, status: typeof import("@/app/api/whatsapp/status/route").POST;
const form = () => new URLSearchParams({ AccountSid: account, From: phone, To: sender, MessageSid: sid, Body: "Hello NOT", ProfileName: "Customer" });
function signed(path: string, params: Record<string, string>, signature?: string) { return new Request(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": signature ?? twilio.getExpectedTwilioSignature(token, `${base}${path}`, params) }, body: new URLSearchParams(params).toString() }); }
beforeAll(async () => { if (!enabled) return; db = emulatorDb("whatsapp-inbox"); inbox = await import("../whatsappInbox"); incoming = (await import("@/app/api/whatsapp/incoming/route")).POST; status = (await import("@/app/api/whatsapp/status/route")).POST; });
beforeEach(async () => {
  if (!enabled) return;
  vi.stubEnv("TWILIO_ACCOUNT_SID", account); vi.stubEnv("TWILIO_AUTH_TOKEN", token); vi.stubEnv("TWILIO_WHATSAPP_FROM", sender); vi.stubEnv("TWILIO_WHATSAPP_ENABLED", "true"); vi.stubEnv("NEXT_PUBLIC_SITE_URL", base);
  await db.recursiveDelete(db.collection("whatsappThreads"));
  external.create.mockReset(); external.push.mockReset(); external.create.mockResolvedValue({ sid: `SM${"d".repeat(32)}`, status: "queued" });
});
afterEach(() => vi.unstubAllEnvs());
describe.skipIf(!enabled)("shared WhatsApp inbox", () => {
  it.each(["SM", "MM"])("rejects forged callbacks and persists signed %s messages exactly once", async prefix => {
    const params = { ...Object.fromEntries(form()), MessageSid: `${prefix}${"c".repeat(32)}` };
    expect((await incoming(signed("/api/whatsapp/incoming", params, "forged"))).status).toBe(403);
    expect((await db.collection("whatsappThreads").get()).empty).toBe(true);
    await Promise.all([incoming(signed("/api/whatsapp/incoming", params)), incoming(signed("/api/whatsapp/incoming", params))]);
    const rows = await db.collection("whatsappThreads").get(); expect(rows.size).toBe(1); expect(rows.docs[0].data().unread).toBe(1); expect(external.push).toHaveBeenCalledTimes(1);
  });
  it("only one teammate claims a conversation concurrently", async () => {
    const { id } = await inbox.saveIncomingWhatsapp(form());
    const results = await Promise.allSettled([inbox.actOnWhatsapp(id, "claim", {}, { uid: "one" }), inbox.actOnWhatsapp(id, "claim", {}, { uid: "two" })]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
  });
  it("makes only one provider call for simultaneous retries of the same reply", async () => {
    const { id } = await inbox.saveIncomingWhatsapp(form()); await inbox.actOnWhatsapp(id, "claim", {}, { uid: "one" });
    const payload = { body: "Hi!", requestId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", lastInboundSid: sid };
    await Promise.all([inbox.actOnWhatsapp(id, "reply", payload, { uid: "one" }), inbox.actOnWhatsapp(id, "reply", payload, { uid: "one" })]);
    expect(external.create).toHaveBeenCalledTimes(1);
  });
  it("keeps staff identity internal even when stale clients request a signature", async () => {
    const actor = { uid: "one", name: "Will" };
    const { id } = await inbox.saveIncomingWhatsapp(form());
    await inbox.actOnWhatsapp(id, "claim", {}, actor);
    const payload = { body: "Hi!", signature: true, requestId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", lastInboundSid: sid };
    await inbox.actOnWhatsapp(id, "reply", payload, actor);
    await inbox.actOnWhatsapp(id, "reply", payload, actor);
    expect(external.create).toHaveBeenCalledTimes(1);
    expect(external.create.mock.calls[0][0].body).toBe("Hi!");
    const message = (await db.doc(`whatsappThreads/${id}/messages/${payload.requestId}`).get()).data();
    expect(message?.body).toBe(external.create.mock.calls[0][0].body);
    expect(message?.senderName).toBe("Will");
    await inbox.actOnWhatsapp(id, "reply", { ...payload, signature: false }, actor);
    expect(external.create).toHaveBeenCalledTimes(1);
    await expect(inbox.actOnWhatsapp(id, "reply", { ...payload, body: "Changed" }, actor)).rejects.toThrow("Identificador");
  });
  it("links only existing orders and can unlink without changing the order", async () => {
    const { id } = await inbox.saveIncomingWhatsapp(form());
    await expect(inbox.actOnWhatsapp(id, "link", { orderId: "missing-wa-test" }, { uid: "one" })).rejects.toThrow("Pedido no encontrado");
    await db.doc("orders/wa-context-test").set({ orderNum: "NAC-TEST", paymentStatus: "pending" });
    await db.doc(`whatsappThreads/${id}`).update({ customerKey: "previous", customerSelectedBy: "one", customerSelectedAt: 1 });
    await inbox.actOnWhatsapp(id, "link", { orderId: "wa-context-test" }, { uid: "one" });
    expect((await db.doc(`whatsappThreads/${id}`).get()).data()?.orderNum).toBe("NAC-TEST");
    expect((await db.doc(`whatsappThreads/${id}`).get()).data()).toMatchObject({ customerKey: null, customerSelectedBy: null, customerSelectedAt: null });
    await db.doc(`whatsappThreads/${id}`).update({ customerKey: "previous", customerSelectedBy: "one", customerSelectedAt: 2 });
    await inbox.actOnWhatsapp(id, "unlink", {}, { uid: "one" });
    expect((await db.doc(`whatsappThreads/${id}`).get()).data()?.orderId).toBeNull();
    expect((await db.doc(`whatsappThreads/${id}`).get()).data()).toMatchObject({ customerKey: null, customerSelectedBy: null, customerSelectedAt: null });
    expect((await db.doc("orders/wa-context-test").get()).data()?.paymentStatus).toBe("pending");
  });
  it("requires assignment, fresh messages and an open 24-hour window", async () => {
    const { id } = await inbox.saveIncomingWhatsapp(form()), payload = { body: "Hi", requestId: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", lastInboundSid: sid };
    await expect(inbox.actOnWhatsapp(id, "reply", payload, { uid: "one" })).rejects.toThrow("Atender");
    await inbox.actOnWhatsapp(id, "claim", {}, { uid: "one" });
    await expect(inbox.actOnWhatsapp(id, "reply", { ...payload, lastInboundSid: "old" }, { uid: "one" })).rejects.toThrow("otro mensaje");
    await db.doc(`whatsappThreads/${id}`).update({ lastInboundAt: Date.now() - 86400000 });
    await expect(inbox.actOnWhatsapp(id, "reply", payload, { uid: "one" })).rejects.toThrow("24 horas"); expect(external.create).not.toHaveBeenCalled();
  });
  it.each(["SM", "MM"])("keeps uncertain sends blocked until a signed %s callback proves the outcome", async prefix => {
    const { id } = await inbox.saveIncomingWhatsapp(form()); await inbox.actOnWhatsapp(id, "claim", {}, { uid: "one" });
    external.create.mockRejectedValueOnce(new Error("network timeout"));
    const requestId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", payload = { body: "Hi", requestId, lastInboundSid: sid };
    await expect(inbox.actOnWhatsapp(id, "reply", payload, { uid: "one" })).rejects.toThrow("No podemos confirmar");
    await inbox.actOnWhatsapp(id, "reply", payload, { uid: "one" }); expect(external.create).toHaveBeenCalledTimes(1);
    const path = `/api/whatsapp/status?thread=${id}&message=${requestId}`, params = { AccountSid: account, From: sender, To: phone, MessageSid: `${prefix}${"d".repeat(32)}`, MessageStatus: "delivered" };
    expect((await status(signed(path, params, "forged"))).status).toBe(403);
    expect((await status(signed(path, { ...params, MessageSid: `HX${"d".repeat(32)}` }))).status).toBe(400);
    expect((await status(signed(path, params))).status).toBe(204);
    await status(signed(path, { ...params, MessageStatus: "sent" }));
    expect((await db.doc(`whatsappThreads/${id}/messages/${requestId}`).get()).data()?.status).toBe("delivered");
    expect((await db.doc(`whatsappThreads/${id}`).get()).data()?.sendingId).toBeNull();
  });
});

