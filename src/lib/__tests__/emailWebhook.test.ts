import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => { throw new Error("No database allowed in webhook unit tests"); } }));
vi.mock("@/lib/emailDelivery", () => ({ applyEmailProviderEvent: vi.fn() }));
const state = vi.hoisted(() => ({ record: vi.fn(), process: vi.fn() }));
vi.mock("@/lib/emailProviderWebhook", async () => ({ ...await vi.importActual<typeof import("../emailProviderWebhook")>("../emailProviderWebhook"),
  recordEmailProviderEvent: state.record, processEmailProviderEvents: state.process }));
import { verifyResendWebhook } from "../emailProviderWebhook";
import { POST } from "@/app/api/email/webhook/route";

// Independent published Svix fixture, rather than a signature derived by the
// implementation being tested: https://github.com/svix/svix-docs/blob/main/content/receiving/verifying-payloads/how.mdx
const secret = "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw";
const id = "msg_p5jXN8AQM9LWM0D4loKWxJek", timestamp = "1614265330";
const payload = '{"test": 2432232314}';
const signature = "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=";
const now = Number(timestamp) * 1000;
const headers = (patch: Record<string, string> = {}) => new Headers({ "svix-id": id, "svix-timestamp": timestamp, "svix-signature": signature, ...patch });
function signed(body: string, patch: Record<string, string> = {}) {
  const value = createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64");
  return headers({ "svix-signature": `v1,${value}`, ...patch });
}

beforeEach(() => { vi.clearAllMocks(); vi.spyOn(Date, "now").mockReturnValue(now); vi.stubEnv("RESEND_WEBHOOK_SECRET", secret);
  state.record.mockResolvedValue(undefined); state.process.mockResolvedValue(1); });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("Svix verification on the exact raw body", () => {
  it("accepts the independently published signature vector", () => {
    expect(verifyResendWebhook(payload, headers(), secret, now)).toBe(true);
  });
  it("rejects a reserialized body, changed message ID, changed time and a wrong key", () => {
    expect(verifyResendWebhook(JSON.stringify(JSON.parse(payload)), headers(), secret, now)).toBe(false);
    expect(verifyResendWebhook(payload, headers({ "svix-id": "other-event" }), secret, now)).toBe(false);
    expect(verifyResendWebhook(payload, headers({ "svix-timestamp": String(Number(timestamp) + 1) }), secret, now)).toBe(false);
    expect(verifyResendWebhook(payload, headers(), `whsec_${Buffer.alloc(24, 1).toString("base64")}`, now)).toBe(false);
  });
  it("rejects old and future signed requests outside the clock window", () => {
    expect(verifyResendWebhook(payload, headers(), secret, now + 301_000)).toBe(false);
    expect(verifyResendWebhook(payload, headers(), secret, now - 301_000)).toBe(false);
    expect(verifyResendWebhook(payload, headers(), secret, now + 300_000)).toBe(true);
  });
  it("supports signature rotation while rejecting wrong versions and truncated signatures", () => {
    expect(verifyResendWebhook(payload, headers({ "svix-signature": `v1,AAAA ${signature}` }), secret, now)).toBe(true);
    expect(verifyResendWebhook(payload, headers({ "svix-signature": signature.replace("v1,", "v2,") }), secret, now)).toBe(false);
    expect(verifyResendWebhook(payload, headers({ "svix-signature": "v1,AAAA" }), secret, now)).toBe(false);
    expect(verifyResendWebhook(payload, headers({ "svix-signature": signature.repeat(100) }), secret, now)).toBe(false);
  });
  it("fails closed for malformed base64 secrets instead of accepting a known empty HMAC key", () => {
    const emptyKeySignature = createHmac("sha256", Buffer.alloc(0)).update(`${id}.${timestamp}.${payload}`).digest("base64");
    expect(verifyResendWebhook(payload, headers({ "svix-signature": `v1,${emptyKeySignature}` }), "whsec_a", now)).toBe(false);
    expect(verifyResendWebhook(payload, headers(), "whsec_====", now)).toBe(false);
    expect(verifyResendWebhook(payload, headers(), "", now)).toBe(false);
  });
});

describe("public webhook route", () => {
  it("verifies and records before processing, without trusting a parsed substitute body", async () => {
    const response = await POST(new Request("https://example.test/api/email/webhook", { method: "POST", headers: headers(), body: payload }));
    expect(response.status).toBe(200);
    expect(state.record).toHaveBeenCalledWith(id, { test: 2432232314 });
    expect(state.process).toHaveBeenCalledWith(5);
    expect(state.record.mock.invocationCallOrder[0]).toBeLessThan(state.process.mock.invocationCallOrder[0]);
  });
  it("does not write or process anything for unsigned or incorrectly signed requests", async () => {
    const response = await POST(new Request("https://example.test/api/email/webhook", { method: "POST", body: payload }));
    expect(response.status).toBe(400);
    expect(state.record).not.toHaveBeenCalled();
    expect(state.process).not.toHaveBeenCalled();
  });
  it("rejects a correctly signed body that is not JSON", async () => {
    const body = "not-json";
    const response = await POST(new Request("https://example.test/api/email/webhook", { method: "POST", headers: signed(body), body }));
    expect(response.status).toBe(400);
    expect(state.record).not.toHaveBeenCalled();
  });
  it("fails closed without a configured webhook key and bounds oversized bodies", async () => {
    vi.stubEnv("RESEND_WEBHOOK_SECRET", "");
    expect((await POST(new Request("https://example.test/api/email/webhook", { method: "POST", headers: headers(), body: payload }))).status).toBe(503);
    vi.stubEnv("RESEND_WEBHOOK_SECRET", secret);
    expect((await POST(new Request("https://example.test/api/email/webhook", { method: "POST", headers: headers({ "Content-Length": "65000" }), body: payload }))).status).toBe(413);
    const body = JSON.stringify({ text: "🧁".repeat(17_000) });
    expect((await POST(new Request("https://example.test/api/email/webhook", { method: "POST", headers: signed(body), body }))).status).toBe(400);
    expect(state.record).not.toHaveBeenCalled();
  });
  it("returns a retryable failure when durable recording fails", async () => {
    state.record.mockRejectedValueOnce(new Error("Synthetic database interruption"));
    expect((await POST(new Request("https://example.test/api/email/webhook", { method: "POST", headers: headers(), body: payload }))).status).toBe(503);
    expect(state.process).not.toHaveBeenCalled();
  });
});
