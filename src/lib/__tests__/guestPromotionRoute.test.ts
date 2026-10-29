import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  actor: { uid: "guest_route", guest: true } as { uid: string; guest: boolean } | null,
  send: vi.fn(), verify: vi.fn(), limit: vi.fn(), init: vi.fn(),
}));
vi.mock("botid/client/core", () => ({ initBotId: m.init }));
vi.mock("@/lib/firebase/admin", () => ({
  verifyBearer: async () => m.actor,
  adminDb: () => ({ doc: () => ({ get: async () => ({ data: () => ({ guestContactEmail: "owner@example.test" }) }) }) }),
}));
vi.mock("@/lib/botProtection", () => ({ checkShopper: async () => null }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: m.limit, clientIp: () => "test", tooManyRequests: () => new Response(null, { status: 429 }) }));
vi.mock("@/lib/guestPromotionVerification", () => ({
  sendGuestPromotionCode: m.send, verifyGuestPromotionCode: m.verify,
  GuestVerificationError: class extends Error { status = 400; },
}));
import { POST } from "@/app/api/guest/promotion-verification/route";
const post = (body: unknown) => POST(new Request("https://example.test/api/guest/promotion-verification", { method: "POST", body: JSON.stringify(body) }));
beforeEach(() => {
  vi.clearAllMocks(); m.actor = { uid: "guest_route", guest: true };
  m.limit.mockResolvedValue({ ok: true }); m.send.mockResolvedValue({ challengeId: "scoped-challenge" });
  m.verify.mockResolvedValue({ verified: true });
});
it("instruments the code endpoint so genuine shoppers can satisfy server bot verification", async () => {
  await import("../../instrumentation-client");
  expect(m.init).toHaveBeenCalledWith(expect.objectContaining({ protect: expect.arrayContaining([
    expect.objectContaining({ path: "/api/guest/promotion-verification", method: "POST" }),
  ]) }));
});
it("requires a guest session and derives identity from it, ignoring client email and UID", async () => {
  const res = await post({ action: "send", uid: "other", email: "other@example.test", locale: "en" });
  expect(res.status).toBe(200); expect(res.headers.get("Cache-Control")).toContain("no-store");
  expect(m.send).toHaveBeenCalledWith("guest_route", "en");
  m.actor = null; expect((await post({ action: "send" })).status).toBe(403);
  m.actor = { uid: "member", guest: false }; expect((await post({ action: "send" })).status).toBe(403);
  expect(m.send).toHaveBeenCalledTimes(1);
});
it("limits sends by IP and verified-session contact before sending and rejects malformed proofs", async () => {
  m.limit.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, retryAfterSec: 60 });
  expect((await post({ action: "send" })).status).toBe(429); expect(m.send).not.toHaveBeenCalled();
  expect(m.limit.mock.calls[1][0]).toMatch(/^guest-promo-email:[a-f0-9]{64}$/);
  expect((await post({ action: "verify", code: 123456, challengeId: "x" })).status).toBe(400);
  expect((await post({ action: "other" })).status).toBe(400);
  expect(m.verify).not.toHaveBeenCalled();
});
