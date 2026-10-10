import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  jobs: [] as (() => Promise<void>)[], after: vi.fn(), shopper: vi.fn(), limit: vi.fn(), ip: vi.fn(),
  auth: vi.fn(), db: vi.fn(), user: vi.fn(), generate: vi.fn(), configured: vi.fn(), send: vi.fn(),
}));
vi.mock("next/server", async () => ({ ...await vi.importActual<typeof import("next/server")>("next/server"), after: mocks.after }));
vi.mock("@/lib/botProtection", () => ({ checkShopper: mocks.shopper }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: mocks.ip, rateLimit: mocks.limit }));
vi.mock("@/lib/firebase/admin", () => ({ adminAuth: mocks.auth, adminDb: mocks.db }));
vi.mock("@/lib/passwordResetEmail", () => ({ isPasswordResetMailConfigured: mocks.configured, sendPasswordResetMail: mocks.send }));
import { POST } from "../../app/api/auth/password-reset/route";

const body = { email: "customer@example.com", locale: "en", next: "/app/pay?order=order-test#payment" };
const action = "https://nac-test.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=mock_code-123&apiKey=fake-key";
function request(value: unknown = body, headers: Record<string, string> = {}) {
  return new Request("https://shop.example.com/api/auth/password-reset", {
    method: "POST", headers: { Origin: "https://shop.example.com", "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin", ...headers }, body: JSON.stringify(value),
  });
}
async function finish() { for (const job of mocks.jobs.splice(0)) await job(); }

beforeEach(() => {
  vi.clearAllMocks(); mocks.jobs.length = 0;
  mocks.after.mockImplementation((job: () => Promise<void>) => { mocks.jobs.push(job); });
  mocks.shopper.mockResolvedValue(null);
  mocks.limit.mockResolvedValue({ ok: true, retryAfterSec: 0 });
  mocks.ip.mockReturnValue("198.51.100.12");
  mocks.auth.mockReturnValue({ getUserByEmail: mocks.user, generatePasswordResetLink: mocks.generate });
  mocks.user.mockResolvedValue({ uid: "test-user", disabled: false, email: body.email });
  mocks.generate.mockResolvedValue(action);
  mocks.configured.mockReturnValue(true);
  mocks.send.mockResolvedValue(true);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("FIREBASE_ADMIN_PROJECT_ID", "nac-test");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "nac-test");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "nac-test.firebaseapp.com");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shop.example.com");
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", undefined);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("POST password recovery", () => {
  it("accepts before lookup or email work, then sends the validated Firebase action", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(mocks.jobs).toHaveLength(1);
    expect(mocks.user).not.toHaveBeenCalled();
    expect(mocks.generate).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
    await finish();
    expect(mocks.user).toHaveBeenCalledWith(body.email);
    expect(mocks.generate).toHaveBeenCalledWith(body.email, { url: "https://shop.example.com/login?next=%2Fapp%2Fpay%3Forder%3Dorder-test%23payment", handleCodeInApp: false });
    expect(mocks.send).toHaveBeenCalledTimes(1);
    const mail = mocks.send.mock.calls[0][0], url = new URL(mail.resetUrl);
    expect(mail.to).toBe(body.email); expect(mail.locale).toBe("en");
    expect(url.origin + url.pathname).toBe("https://nac-test.firebaseapp.com/__/auth/action");
    expect(url.searchParams.get("lang")).toBe("en");
    expect(mocks.db).not.toHaveBeenCalled();
    expect(console.error).not.toHaveBeenCalled();
  });
  it.each(["existing", "absent", "disabled"])("returns the same accepted body and status for a %s account", async kind => {
    if (kind === "absent") mocks.user.mockRejectedValue(Object.assign(new Error("Sensitive account details"), { code: "auth/user-not-found" }));
    if (kind === "disabled") mocks.user.mockResolvedValue({ disabled: true });
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(mocks.user).not.toHaveBeenCalled();
    await finish();
    expect(mocks.send).toHaveBeenCalledTimes(kind === "existing" ? 1 : 0);
    expect(mocks.generate).toHaveBeenCalledTimes(kind === "existing" ? 1 : 0);
    expect(console.error).not.toHaveBeenCalled();
  });
  it("does not delay the accepted response while the provider is still sending", async () => {
    let complete!: (sent: boolean) => void;
    mocks.send.mockImplementation(() => new Promise<boolean>(resolve => { complete = resolve; }));
    expect((await POST(request())).status).toBe(200);
    const work = finish();
    await vi.waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(1));
    complete(true); await work;
  });
  it.each(["lookup", "generate", "invalid-link", "send-throws", "send-unconfirmed"])("keeps %s failure private and never logs a token, recipient or exception", async stage => {
    const secret = "PRIVATE-CODE-customer@example.com", failure = new Error(secret);
    if (stage === "lookup") mocks.user.mockRejectedValue(failure);
    if (stage === "generate") mocks.generate.mockRejectedValue(failure);
    if (stage === "invalid-link") mocks.generate.mockResolvedValue(`https://evil.example/?oobCode=${secret}`);
    if (stage === "send-throws") mocks.send.mockRejectedValue(failure);
    if (stage === "send-unconfirmed") mocks.send.mockResolvedValue(false);
    const response = await POST(request());
    expect(response.status).toBe(200); expect(await response.json()).toEqual({ ok: true });
    await expect(finish()).resolves.toBeUndefined();
    if (["lookup", "generate", "invalid-link"].includes(stage)) expect(mocks.send).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledTimes(1);
    const logs = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logs).not.toContain(secret); expect(logs).not.toContain(body.email); expect(logs).not.toContain("mock_code-123");
    expect(mocks.db).not.toHaveBeenCalled();
  });
  it("does not send if Firebase reports the user was disabled after the lookup", async () => {
    mocks.generate.mockRejectedValue({ code: "auth/user-disabled" });
    expect((await POST(request())).status).toBe(200);
    await finish(); expect(mocks.send).not.toHaveBeenCalled(); expect(console.error).not.toHaveBeenCalled();
  });
  it.each(["mail", "site", "admin"])("reports a global %s configuration failure before account lookup", async setting => {
    if (setting === "mail") mocks.configured.mockReturnValue(false);
    if (setting === "site") vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://untrusted.example");
    if (setting === "admin") mocks.auth.mockImplementation(() => { throw new Error("PRIVATE-KEY"); });
    const response = await POST(request());
    expect(response.status).toBe(503); expect((await response.json()).code).toBe("auth/reset-unavailable");
    expect(mocks.user).not.toHaveBeenCalled(); expect(mocks.generate).not.toHaveBeenCalled(); expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.jobs).toHaveLength(0);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("PRIVATE-KEY");
  });
  it.each(["password-reset-ip:", "password-reset-email:", "password-reset-cooldown:"])("enforces %s before scheduling any email", async prefix => {
    mocks.limit.mockImplementation(async (key: string) => ({ ok: !key.startsWith(prefix), retryAfterSec: 45 }));
    const response = await POST(request());
    expect(response.status).toBe(429); expect((await response.json()).code).toBe("auth/too-many-requests");
    expect(response.headers.get("Retry-After")).toBe("45");
    expect(mocks.user).not.toHaveBeenCalled(); expect(mocks.jobs).toHaveLength(0);
  });
  it("shares the email limits across casing/whitespace and stores only hashed rate-limit identifiers", async () => {
    await POST(request({ ...body, email: " Customer@Example.com " }));
    const first = mocks.limit.mock.calls.map(call => call[0]);
    mocks.limit.mockClear();
    await POST(request());
    expect(mocks.limit.mock.calls.map(call => call[0])).toEqual(first);
    expect(first).toHaveLength(3);
    for (const key of first) {
      expect(key).toMatch(/^password-reset-(ip|email|cooldown):[a-f0-9]{64}$/);
      expect(key).not.toContain(body.email); expect(key).not.toContain("198.51.100.12");
    }
  });
  it("fails closed if the rate limiter itself rejects", async () => {
    mocks.limit.mockRejectedValue(new Error("PRIVATE-rate-error"));
    expect((await POST(request())).status).toBe(503);
    expect(mocks.user).not.toHaveBeenCalled(); expect(mocks.jobs).toHaveLength(0);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("PRIVATE-rate-error");
  });
  it("checks BotID before any auth initialization or database counter", async () => {
    mocks.shopper.mockResolvedValue(Response.json({ code: "verification_required" }, { status: 403 }));
    const response = await POST(request());
    expect(response.status).toBe(403); expect(mocks.auth).not.toHaveBeenCalled(); expect(mocks.limit).not.toHaveBeenCalled();
  });
  it.each<Record<string, string>>([
    { Origin: "https://evil.example" }, { Origin: "null" }, { Origin: "" },
    { "Sec-Fetch-Site": "cross-site" }, { "Sec-Fetch-Site": "same-site" },
    { "Content-Type": "text/plain" },
  ])("rejects a foreign or non-JSON request before any side effects", async headers => {
    const response = await POST(request(body, headers));
    expect(response.status).toBe(403); expect(mocks.shopper).not.toHaveBeenCalled(); expect(mocks.auth).not.toHaveBeenCalled(); expect(mocks.limit).not.toHaveBeenCalled();
  });
  it.each([{}, [], { email: "broken" }, { email: "a\u0000@example.com" }])("reports invalid input with the client auth error code", async value => {
    const response = await POST(request(value));
    expect(response.status).toBe(400); expect((await response.json()).code).toBe("auth/invalid-email");
    expect(mocks.auth).not.toHaveBeenCalled(); expect(mocks.jobs).toHaveLength(0);
  });
});
