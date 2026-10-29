import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ check: vi.fn(), db: vi.fn(), auth: vi.fn() }));
vi.mock("botid/server", () => ({ checkBotId: mocks.check }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: mocks.db, verifyBearer: mocks.auth }));
import { checkShopper } from "../botProtection";
const routes = {
  orders: () => import("../../app/api/orders/route"),
  "guest/session": () => import("../../app/api/guest/session/route"),
  "guest/promotion-verification": () => import("../../app/api/guest/promotion-verification/route"),
  "orders/zelle-proof": () => import("../../app/api/orders/zelle-proof/route"),
  preorder: () => import("../../app/api/preorder/route"),
  newsletter: () => import("../../app/api/newsletter/route"),
};

beforeEach(() => { vi.clearAllMocks(); });

describe("shopper verification", () => {
  it("allows a verified human with the basic check", async () => {
    mocks.check.mockResolvedValue({ isBot: false, isHuman: true });
    expect(await checkShopper()).toBeNull();
    expect(mocks.check).toHaveBeenCalledWith({ advancedOptions: { checkLevel: "basic" } });
  });
  it.each([
    { isBot: true, isHuman: false },
    { isBot: true, isHuman: true },
    { isBot: false },
  ])("rejects automated or ambiguous results", async result => {
    mocks.check.mockResolvedValue(result);
    expect((await checkShopper())?.status).toBe(403);
  });
  it("asks the shopper to retry on verification failure instead of allowing the request", async () => {
    mocks.check.mockRejectedValue(new Error("unavailable"));
    const res = await checkShopper();
    expect(res?.status).toBe(503);
    expect(res?.headers.get("Retry-After")).toBe("30");
  });
  it.each(Object.keys(routes) as (keyof typeof routes)[])(
    "blocks POST /api/%s before authentication or database work, even with a spoofed human header",
    async route => {
      mocks.check.mockResolvedValue({ isBot: true, isHuman: false });
      const { POST } = await routes[route]();
      const res = await POST(new Request(`https://example.com/api/${route}`, {
        method: "POST", headers: { "x-is-human": "true" }, body: "{}",
      }));
      expect(res.status).toBe(403);
      expect(mocks.auth).not.toHaveBeenCalled();
      expect(mocks.db).not.toHaveBeenCalled();
    },
  );
});
