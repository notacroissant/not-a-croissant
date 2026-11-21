import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import twilio from "twilio";
import { emulatorDb } from "./emulatorDb";
import type { Order } from "../types";
import { orderWhatsappConsent, WHATSAPP_CONSENT_VERSION } from "../whatsappConsent";
import { WHATSAPP_ACCOUNT, WHATSAPP_SENDER } from "../whatsappTemplates";
import templates from "../whatsappCoordinationTemplates.json";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ create: vi.fn(), fetch: vi.fn() }));
vi.mock("twilio", async original => { const actual = await original<{ default: typeof twilio }>(); return { ...actual, default: Object.assign(() => ({ messages: { create: mocks.create } }), actual.default) }; });
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => emulatorDb("wa-coordinate"), verifyAdmin: async (auth: string | null) => auth === "Bearer admin" ? { uid: "admin", name: "Will" } : null }));
vi.mock("@/lib/push", () => ({ sendAdminPush: vi.fn() }));
vi.mock("@/lib/audit", () => ({ auditLog: vi.fn(), actorFrom: (actor: unknown) => actor }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: async () => ({ ok: true }) }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST, actor = { uid: "admin", name: "Will" }, phone = "+12125550142", token = "test-only", providerSid = `SM${"d".repeat(32)}`;
const enSid = `HX${"a".repeat(32)}`, esSid = `HX${"b".repeat(32)}`, first = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", second = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
let db: FirebaseFirestore.Firestore, server: typeof import("../whatsappCoordinationServer"), route: typeof import("@/app/api/admin/whatsapp/coordinate/route"), callback: typeof import("@/app/api/whatsapp/status/route").POST;
let templateStatus = "approved", templateCategory = "UTILITY", wrongBody = false;
async function seed(locale: "en" | "es" = "en", patch: Record<string, unknown> = {}) {
  const order = { id: "coord-test", orderNum: "NOT-1042", customerName: "Alex", customerPhone: phone, locale, fulfillment: "pickup", status: 0, paymentStatus: "pending", notificationChannel: "whatsapp", whatsappConsent: orderWhatsappConsent(true, phone, locale, "/app/checkout", 1, WHATSAPP_CONSENT_VERSION), ...patch } as Order;
  await db.doc(`orders/${order.id}`).set(order); return order;
}
async function request(requestId = first) { const preview = await server.coordinationPreview("coord-test", actor); return { requestId, previewKey: preview.previewKey }; }
function signedCallback(threadId: string, messageId: string, status = "delivered") {
  const url = `https://www.notacroissant.com/api/whatsapp/status?thread=${threadId}&message=${messageId}`;
  const params = { AccountSid: WHATSAPP_ACCOUNT, From: WHATSAPP_SENDER, To: `whatsapp:${phone}`, MessageSid: providerSid, MessageStatus: status };
  return new Request(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": twilio.getExpectedTwilioSignature(token, url, params) }, body: new URLSearchParams(params) });
}
beforeAll(async () => { if (!enabled) return; db = emulatorDb("wa-coordinate"); server = await import("../whatsappCoordinationServer"); route = await import("@/app/api/admin/whatsapp/coordinate/route"); callback = (await import("@/app/api/whatsapp/status/route")).POST; });
beforeEach(async () => {
  if (!enabled) return;
  vi.stubEnv("VERCEL_ENV", "production"); vi.stubEnv("TWILIO_ACCOUNT_SID", WHATSAPP_ACCOUNT); vi.stubEnv("TWILIO_AUTH_TOKEN", token); vi.stubEnv("TWILIO_WHATSAPP_FROM", WHATSAPP_SENDER); vi.stubEnv("TWILIO_WHATSAPP_ENABLED", "true"); vi.stubEnv("TWILIO_WHATSAPP_ORDERS_ENABLED", "false"); vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.notacroissant.com");
  for (const collection of ["orders", "whatsappThreads", "whatsappPreferences", "whatsappCoordinations", "whatsappCoordinationOperations"]) await db.recursiveDelete(db.collection(collection));
  mocks.create.mockReset().mockResolvedValue({ sid: providerSid, status: "queued" });
  templateStatus = "approved"; templateCategory = "UTILITY"; wrongBody = false;
  mocks.fetch.mockReset().mockImplementation(async (url: string) => {
    if (url.includes("ApprovalRequests")) { const es = url.includes(esSid); return Response.json({ account_sid: WHATSAPP_ACCOUNT, sid: es ? esSid : enSid, whatsapp: { name: es ? templates.es.name : templates.en.name, status: templateStatus, category: templateCategory } }); }
    return Response.json({ contents: Object.entries(templates).map(([language, t]) => ({ sid: language === "es" ? esSid : enSid, account_sid: WHATSAPP_ACCOUNT, language, friendly_name: t.name, types: { "twilio/text": { body: wrongBody ? "unexpected" : t.body } } })), meta: { next_page_url: null } });
  });
  vi.stubGlobal("fetch", mocks.fetch);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe.skipIf(!enabled)("manual outbound WhatsApp coordination", () => {
  it.each(["en", "es"] as const)("starts a conversation in %s without any inbound message while automation stays off", async locale => {
    await seed(locale, { fulfillment: "delivery" });
    const preview = await server.coordinationPreview("coord-test", actor); expect(preview.canSend).toBe(true);
    const result = await server.sendCoordination("coord-test", { ...await request(), body: "Untrusted override", locale: locale === "en" ? "es" : "en" }, actor);
    expect(result.status).toBe("queued");
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ contentSid: locale === "es" ? esSid : enSid, contentVariables: JSON.stringify({ "1": "Alex", "2": locale === "es" ? "la entrega" : "delivery", "3": "NOT-1042" }) }));
    expect((await db.doc(`whatsappThreads/${result.threadId}`).get()).data()).toMatchObject({ lastInboundAt: 0, assignedUid: "admin", sendingId: null });
    expect((await db.doc(`whatsappThreads/${result.threadId}/messages/${first}`).get()).data()).toMatchObject({ body: preview.body, locale, automatic: false, senderName: "Will" });
    expect(process.env.TWILIO_WHATSAPP_ORDERS_ENABLED).toBe("false");
  });
  it("requires an admin for both preview and sending", async () => {
    const url = "https://www.notacroissant.com/api/admin/whatsapp/coordinate?orderId=coord-test";
    expect((await route.GET(new Request(url))).status).toBe(403);
    expect((await route.POST(new Request(url, { method: "POST", body: "{}" }))).status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it.each([{ whatsappConsent: null }, { customerPhone: "+12125550143" }, { notificationChannel: "sms" }, { cancelledAt: 1 }, { paymentStatus: "refunded" }, { status: 4 }])("rejects an ineligible order %j", async patch => {
    await seed("en", patch); const preview = await server.coordinationPreview("coord-test", actor); expect(preview.canSend).toBe(false);
    await expect(server.sendCoordination("coord-test", { requestId: first, previewKey: preview.previewKey }, actor)).rejects.toThrow(); expect(mocks.create).not.toHaveBeenCalled();
  });
  it.each(["pending", "rejected"])("blocks %s templates, unexpected content and marketing reclassification", async status => {
    await seed(); templateStatus = status;
    expect((await server.coordinationPreview("coord-test", actor)).canSend).toBe(false);
    await expect(server.sendCoordination("coord-test", await request(), actor)).rejects.toThrow("aprobado");
    templateStatus = "approved"; templateCategory = "MARKETING";
    expect((await server.coordinationPreview("coord-test", actor)).canSend).toBe(false);
    templateCategory = "UTILITY"; wrongBody = true;
    expect((await server.coordinationPreview("coord-test", actor)).canSend).toBe(false);
    expect(mocks.create).not.toHaveBeenCalled();
  });
  it("rejects a language change after preview and rechecks changes during approval lookup", async () => {
    await seed("es"); const payload = await request(); await db.doc("orders/coord-test").update({ locale: "en" });
    await expect(server.sendCoordination("coord-test", payload, actor)).rejects.toThrow("cambiaron");
    const current = await request(), normal = mocks.fetch.getMockImplementation()!;
    mocks.fetch.mockImplementation(async (...args) => { const response = await normal(...args); if (String(args[0]).includes("ApprovalRequests")) await db.doc("orders/coord-test").update({ cancelledAt: 1 }); return response; });
    await expect(server.sendCoordination("coord-test", current, actor)).rejects.toThrow("cerrado"); expect(mocks.create).not.toHaveBeenCalled();
  });
  it("deduplicates concurrent retries and blocks another initiation for 24 hours", async () => {
    await seed(); const payload = await request();
    await Promise.all([server.sendCoordination("coord-test", payload, actor), server.sendCoordination("coord-test", payload, actor)]);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    await expect(server.sendCoordination("coord-test", { ...payload, requestId: second }, actor)).rejects.toThrow("24 horas");
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
  it("serializes different send requests for the same order", async () => {
    await seed(); const payload = await request();
    const results = await Promise.allSettled([server.sendCoordination("coord-test", payload, actor), server.sendCoordination("coord-test", { ...payload, requestId: second }, actor)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1); expect(mocks.create).toHaveBeenCalledTimes(1);
  });
  it("keeps unknown sends locked, recovers from signed callbacks and never resends on retry", async () => {
    await seed(); const payload = await request(); mocks.create.mockRejectedValueOnce(new Error("timeout"));
    const result = await server.sendCoordination("coord-test", payload, actor); expect(result.status).toBe("unknown");
    expect((await server.sendCoordination("coord-test", payload, actor)).status).toBe("unknown");
    await expect(server.sendCoordination("coord-test", { ...payload, requestId: second }, actor)).rejects.toThrow("pendiente");
    expect((await callback(signedCallback(result.threadId, first))).status).toBe(204);
    expect((await server.sendCoordination("coord-test", payload, actor)).status).toBe("delivered");
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });
  it("does not overwrite a delivered callback with a later provider timeout", async () => {
    await seed(); const preview = await server.coordinationPreview("coord-test", actor), payload = await request();
    mocks.create.mockImplementationOnce(async () => { await callback(signedCallback(preview.threadId!, first)); throw new Error("timeout after acceptance"); });
    expect((await server.sendCoordination("coord-test", payload, actor)).status).toBe("delivered");
    expect((await db.doc(`whatsappThreads/${preview.threadId}`).get()).data()?.sendingId).toBeNull();
  });
  it("honors provider opt-out errors for future attempts", async () => {
    await seed(); const payload = await request(); mocks.create.mockRejectedValueOnce({ status: 400, code: 21610 });
    expect((await server.sendCoordination("coord-test", payload, actor)).status).toBe("failed");
    expect((await server.coordinationPreview("coord-test", actor)).reason).toContain("pidió no recibir");
    await expect(server.sendCoordination("coord-test", { ...payload, requestId: second }, actor)).rejects.toThrow("pidió no recibir");
  });
  it("does not interrupt another teammate or an active reply window", async () => {
    await seed(); const preview = await server.coordinationPreview("coord-test", actor);
    await db.doc(`whatsappThreads/${preview.threadId}`).set({ assignedUid: "other", assignedName: "Sofi" });
    expect((await server.coordinationPreview("coord-test", actor)).reason).toContain("Sofi");
    await db.doc(`whatsappThreads/${preview.threadId}`).set({ lastInboundAt: Date.now() });
    expect((await server.coordinationPreview("coord-test", actor)).reason).toContain("ya escribió");
  });
  it("never sends from previews even if real credentials are present", async () => {
    await seed(); vi.stubEnv("VERCEL_ENV", "preview");
    expect((await server.coordinationPreview("coord-test", actor)).canSend).toBe(false);
    await expect(server.sendCoordination("coord-test", await request(), actor)).rejects.toThrow("entorno"); expect(mocks.create).not.toHaveBeenCalled();
  });
});
