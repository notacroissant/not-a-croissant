import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkCoupon, couponFromData } from "../coupon";

const state = vi.hoisted(() => ({ docs: new Map<string, Record<string, unknown>>(), write: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({
  verifyBearer: async () => ({ uid: "test-owner", email: "owner@example.test" }),
  adminDb: () => ({ doc: (path: string) => ({
    get: async () => ({ exists: state.docs.has(path), data: () => state.docs.get(path) }),
    set: async (value: Record<string, unknown>, options?: { merge: boolean }) => {
      state.write(path, value);
      state.docs.set(path, { ...(options?.merge ? state.docs.get(path) : {}), ...value });
    },
  }) }),
}));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "offline", rateLimit: async () => ({ ok: true }), tooManyRequests: vi.fn() }));
import { GET } from "@/app/api/referral/route";

const now = Date.parse("2026-10-10T12:00:00Z");
const base = { code: "TEST-CODE", type: "percent", value: 10, active: true, minCents: 0, expiresAt: now + 86400000, usageLimit: 10, usedCount: 2, referrerUid: "test-owner", createdAt: now - 86400000 };
const read = () => GET(new Request("https://example.test/api/referral"));
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(now); vi.clearAllMocks(); state.docs.clear();
  state.docs.set("users/test-owner", { name: "Test", referralCode: "TEST-CODE" });
});
afterEach(() => vi.useRealTimers());

describe("referral availability shown to its owner", () => {
  it.each([
    ["expired", { expiresAt: now }],
    ["exhausted", { usedCount: 10 }],
    ["paused", { active: false }],
    ["scheduled", { startsAt: now + 1 }],
  ])("shows %s without renewing or extending the coupon", async (status, change) => {
    const original = { ...base, ...(change as Record<string, unknown>) };
    state.docs.set("coupons/TEST-CODE", original);
    const response = await read();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ code: "TEST-CODE", status, canShare: false });
    expect(checkCoupon(couponFromData("TEST-CODE", original), 3000, now).ok).toBe(false);
    expect(state.write).not.toHaveBeenCalled();
    expect(state.docs.get("coupons/TEST-CODE")).toEqual(original);
  });
  it("returns the real expiry and remaining uses for an available code", async () => {
    state.docs.set("coupons/TEST-CODE", base);
    const response = await read();
    expect(await response.json()).toMatchObject({ status: "active", canShare: true, uses: 2, usageLimit: 10, remainingUses: 8, expiresAt: now + 86400000 });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(state.write).not.toHaveBeenCalled();
  });
  it("preserves the original ten-use, ninety-day limits for a newly created code", async () => {
    const response = await read();
    expect(await response.json()).toMatchObject({ canShare: true, remainingUses: 10, expiresAt: now + 90 * 86400000 });
    expect(state.docs.get("coupons/TEST-CODE")).toMatchObject({ usageLimit: 10, usedCount: 0, value: 10, referrerUid: "test-owner" });
  });
  it("does not offer a saved code that belongs to another account", async () => {
    state.docs.set("coupons/TEST-CODE", { ...base, referrerUid: "another-owner" });
    expect(await (await read()).json()).toMatchObject({ status: "unavailable", canShare: false });
    expect(state.write).not.toHaveBeenCalled();
  });
});
