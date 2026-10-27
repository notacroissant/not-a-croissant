import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  read: vi.fn(async () => ({ data: () => ({ email: "person@example.com", locale: "en" }) })),
  recorded: vi.fn(async () => ({ exists: true })), mark: vi.fn(async () => {}),
  list: vi.fn(), request: vi.fn(), inspect: vi.fn(), confirm: vi.fn(), unsubscribe: vi.fn(),
  send: vi.fn(async () => true), rate: vi.fn(async () => ({ ok: true, retryAfterSec: 0 })),
  shopper: vi.fn(async (): Promise<Response | null> => null),
}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => ({ doc: (path: string) => ({ get: path.startsWith("emailDeliveries/") ? mocks.recorded : mocks.read }) }),
  verifyAdmin: async (header: string) => header === "Bearer admin" ? { uid: "admin", email: "admin@example.com" } : null,
}));
vi.mock("@/lib/newsletterServer", async importOriginal => ({
  ...await importOriginal<typeof import("../newsletterServer")>(),
  requestNewsletterSubscription: mocks.request,
  inspectNewsletterConfirmation: mocks.inspect,
  confirmNewsletterSubscription: mocks.confirm,
  unsubscribeNewsletter: mocks.unsubscribe,
  listNewsletterSubscribers: mocks.list,
  markNewsletterLifecycleEnqueued: mocks.mark,
}));
vi.mock("@/lib/email", () => ({ sendEmail: mocks.send, newsletterWelcomeEmail: (locale: string) => ({ locale, subject: "Welcome", body: "Welcome" }) }));
vi.mock("@/lib/botProtection", () => ({ checkShopper: mocks.shopper }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "test-only-ip", rateLimit: mocks.rate, tooManyRequests: () => new Response("rate limit", { status: 429 }) }));
import { NEWSLETTER_CONSENT_VERSION, subscriberId, subscriberRow } from "../newsletter";
import { signEmail, unsubscribeUrl } from "../unsubscribe";
import * as signup from "@/app/api/newsletter/route";
import * as confirm from "@/app/api/newsletter/confirm/route";
import * as unsubscribe from "@/app/api/unsubscribe/route";
import * as subscribers from "@/app/api/admin/email/subscribers/route";

const row = subscriberRow(subscriberId("person@example.com"), { email: "person@example.com", locale: "en", status: "unsubscribed", unsubscribedAt: 123 });
function request(path: string, body?: unknown, who = "admin") {
  return new Request(`https://example.com${path}`, { method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${who}`, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("UNSUBSCRIBE_SECRET", "test-only-signing-secret");
  vi.stubEnv("RESEND_API_KEY", "test-only-provider-key");
  mocks.read.mockResolvedValue({ data: () => ({ email: "person@example.com", locale: "en" }) });
  mocks.unsubscribe.mockResolvedValue(row);
  mocks.inspect.mockResolvedValue({ state: "ready", locale: "en" });
  mocks.confirm.mockResolvedValue({ state: "confirmed", locale: "en", welcome: { email: "person@example.com", locale: "en", dedupeKey: "newsletter-welcome:stable", confirmationId: "a".repeat(32) } });
  mocks.request.mockResolvedValue({ email: "person@example.com", locale: "en", confirmationId: "a".repeat(32), url: "https://example.com/api/newsletter/confirm?token=opaque", dedupeKey: "newsletter-confirmation:stable", lifecycleId: `confirmation-${"a".repeat(32)}` });
  mocks.send.mockResolvedValue(true);
  mocks.recorded.mockResolvedValue({ exists: true });
  mocks.rate.mockResolvedValue({ ok: true, retryAfterSec: 0 });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("public newsletter lifecycle", () => {
  it("requests proof before sending marketing and carries a stable delivery identity", async () => {
    const response = await signup.POST(request("/api/newsletter", { email: "Person@Example.com", locale: "en", consentVersion: NEWSLETTER_CONSENT_VERSION }));
    expect(response.status).toBe(200);
    expect(mocks.request).toHaveBeenCalledWith("person@example.com", "en");
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ dedupeKey: "newsletter-confirmation:stable", newsletter: { kind: "confirmation", confirmationId: "a".repeat(32) } }));
    expect(JSON.stringify(mocks.rate.mock.calls)).not.toContain("person@example.com");
  });
  it("acknowledges the durable request without disclosing membership on a provider failure", async () => {
    mocks.send.mockResolvedValue(false);
    const response = await signup.POST(request("/api/newsletter", { email: "person@example.com", locale: "en", consentVersion: NEWSLETTER_CONSENT_VERSION }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, status: "check-email" });
    expect(mocks.mark).toHaveBeenCalledWith(`confirmation-${"a".repeat(32)}`);
  });
  it("does not acknowledge a subscription request that could not be saved", async () => {
    mocks.request.mockRejectedValueOnce(new Error("database unavailable"));
    const response = await signup.POST(request("/api/newsletter", { email: "person@example.com", locale: "en", consentVersion: NEWSLETTER_CONSENT_VERSION }));
    expect(response.status).toBe(503);
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("keeps recovery pending if the request is saved but no delivery row exists", async () => {
    mocks.send.mockResolvedValue(false);
    mocks.recorded.mockResolvedValue({ exists: false });
    const response = await signup.POST(request("/api/newsletter", { email: "person@example.com", locale: "en", consentVersion: NEWSLETTER_CONSENT_VERSION }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, status: "check-email" });
    expect(mocks.mark).not.toHaveBeenCalled();
  });
  it("requires the versioned subscription choice", async () => {
    const response = await signup.POST(request("/api/newsletter", { email: "person@example.com" }));
    expect(response.status).toBe(400);
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("GET confirmation only shows a form, with no mutation or email", async () => {
    const response = await confirm.GET(request("/api/newsletter/confirm?token=opaque&lang=en"));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('method="post"');
    expect(mocks.confirm).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("POST confirmation uses the welcome identity; a welcome failure does not undo the saved consent", async () => {
    mocks.send.mockResolvedValue(false);
    const response = await confirm.POST(request("/api/newsletter/confirm", { token: "opaque", lang: "en" }));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Subscription confirmed");
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ dedupeKey: "newsletter-welcome:stable", newsletter: { kind: "marketing", confirmationId: "a".repeat(32) } }));
  });
});

describe("unsubscribe safety", () => {
  it("GET accepts old signed links and only presents the localized POST form", async () => {
    const url = `/api/unsubscribe?e=person%40example.com&t=${signEmail("person@example.com")}`;
    const response = await unsubscribe.GET(request(url));
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain('lang="en"');
    expect(html).toContain('method="post"');
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
  });
  it("returns failure instead of announcing a saved unsubscribe when the database fails", async () => {
    mocks.unsubscribe.mockRejectedValueOnce(new Error("database failed"));
    const response = await unsubscribe.POST(new Request(unsubscribeUrl("person@example.com", "en"), { method: "POST", body: "human=1" }));
    expect(response.status).toBe(503);
    const html = await response.text();
    expect(html).toContain("Unsubscribe not confirmed");
    expect(html).not.toContain("You are unsubscribed");
  });
  it("supports mail-client one-click POST and does not acknowledge a failed write", async () => {
    const makeRequest = () => new Request(unsubscribeUrl("person@example.com", "en"), { method: "POST", body: "List-Unsubscribe=One-Click" });
    expect((await unsubscribe.POST(makeRequest())).status).toBe(200);
    expect(mocks.unsubscribe).toHaveBeenCalledWith("person@example.com", "one-click", expect.any(Object));
    mocks.unsubscribe.mockRejectedValueOnce(new Error("unavailable"));
    expect((await unsubscribe.POST(makeRequest())).status).toBe(503);
  });
  it("cannot forge campaign attribution by adding a campaign to a legacy link", async () => {
    const url = new URL(unsubscribeUrl("person@example.com"));
    url.searchParams.set("c", "10000000-1111-2222-3333-444444444444");
    const response = await unsubscribe.POST(new Request(url, { method: "POST", body: "List-Unsubscribe=One-Click" }));
    expect(response.status).toBe(400);
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });
});

describe("administrator subscriber API", () => {
  it.each(["customer", "editor", "driver"])("denies %s before reading or mutating", async who => {
    expect((await subscribers.GET(request("/api/admin/email/subscribers", undefined, who))).status).toBe(403);
    expect((await subscribers.POST(request("/api/admin/email/subscribers", { action: "unsubscribe", id: row.id }, who))).status).toBe(403);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });
  it("validates filters and refuses arbitrary imports or activation", async () => {
    expect((await subscribers.GET(request("/api/admin/email/subscribers?status=made-up"))).status).toBe(400);
    expect((await subscribers.POST(request("/api/admin/email/subscribers", { action: "activate", id: row.id }))).status).toBe(400);
    expect((await subscribers.POST(request("/api/admin/email/subscribers", { action: "unsubscribe", id: row.id, status: "active" }))).status).toBe(400);
    expect(mocks.unsubscribe).not.toHaveBeenCalled();
  });
  it("passes the verified actor to the atomic manual unsubscribe", async () => {
    const response = await subscribers.POST(request("/api/admin/email/subscribers", { action: "unsubscribe", id: row.id }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(mocks.unsubscribe).toHaveBeenCalledWith("person@example.com", "admin", { actor: { uid: "admin", email: "admin@example.com" } });
  });
});
