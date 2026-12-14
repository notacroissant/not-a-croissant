import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyBearer: vi.fn(), roleOfUid: vi.fn(), blocked: vi.fn(),
  rateLimit: vi.fn(), lookup: vi.fn(), create: vi.fn(),
}));
vi.mock("@/lib/firebase/admin", () => ({
  verifyBearer: mocks.verifyBearer,
  roleOfUid: mocks.roleOfUid,
  adminDb: () => ({ doc: (path: string) => ({
    get: async () => ({ exists: true, data: () => mocks.lookup(path) }),
    create: (value: unknown) => mocks.create(path, value),
  }) }),
}));
vi.mock("@/lib/rateLimit", () => ({
  clientIp: () => "198.51.100.10",
  rateLimit: (...args: unknown[]) => mocks.rateLimit(...args),
  tooManyRequests: () => Response.json({ error: "RATE_LIMIT" }, { status: 429 }),
}));
vi.mock("@/lib/botProtection", () => ({ checkShopper: () => mocks.blocked() }));
import { POST } from "@/app/api/orders/zelle-upload-grant/route";

const order = { id: "one", userId: "customer1", paymentMethod: "zelle", paymentStatus: "pending",
  fulfillment: "pickup", cancelledAt: null, zelleProofUrl: null };
const request = (body: Record<string, unknown>, token = "Bearer customer") => new Request("https://www.notacroissant.com/api/orders/zelle-upload-grant", {
  method: "POST", headers: { Authorization: token, "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.verifyBearer.mockResolvedValue({ uid: "customer1", email_verified: true });
  mocks.roleOfUid.mockResolvedValue("customer");
  mocks.blocked.mockResolvedValue(null);
  mocks.rateLimit.mockResolvedValue({ ok: true, retryAfterSec: 0 });
  mocks.lookup.mockImplementation((path: string) => path === "orders/one" ? order : null);
  mocks.create.mockResolvedValue(undefined);
});

describe("Zelle upload grant authorization", () => {
  it("refuses unknown sessions before any database request", async () => {
    mocks.verifyBearer.mockResolvedValue(null);
    expect((await POST(request({ orderId: "one", extension: "jpg" }))).status).toBe(401);
    expect(mocks.lookup).not.toHaveBeenCalled();
  });

  it("allows only the unpaid customer's own active Zelle order", async () => {
    for (const patch of [{ userId: "someoneElse" }, { paymentStatus: "paid" },
      { paymentMethod: "card" }, { cancelledAt: 1234 }, { zelleProofUrl: "saved" },
      { fulfillment: "delivery", confirmedDate: null }]) {
      mocks.lookup.mockReturnValueOnce({ ...order, ...patch });
      expect((await POST(request({ orderId: "one", extension: "jpg" }))).status).toBe(403);
    }
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("issues an expiring, one-object grant with matching order, uid and filename", async () => {
    const before = Date.now();
    const response = await POST(request({ orderId: "one", extension: "png" }));
    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.path).toMatch(/^zelle-proofs\/customer1\/one\/[a-f0-9-]{36}\/comprobante\.png$/);
    const [path, grant] = mocks.create.mock.calls[0];
    expect(path).toMatch(/^zelleUploadGrants\//);
    expect(grant).toMatchObject({ uid: "customer1", orderId: "one", fileName: "comprobante.png" });
    expect(grant.expiresAt.toMillis()).toBeGreaterThan(before);
    expect(grant.expiresAt.toMillis() - before).toBeLessThanOrEqual(11 * 60_000);
  });

  it("lets administrators attach evidence to manual orders without bypassing quotas", async () => {
    mocks.roleOfUid.mockResolvedValue("admin");
    mocks.lookup.mockReturnValueOnce({ ...order, userId: "manual", paymentStatus: "paid" });
    expect((await POST(request({ orderId: "one", extension: "webp" }))).status).toBe(200);
    expect(mocks.blocked).not.toHaveBeenCalled();
    expect(mocks.rateLimit).toHaveBeenCalledTimes(3);
  });

  it("never accepts arbitrary file extensions or path traversal", async () => {
    for (const extension of ["svg", "heic", "../jpg", "pdf"]) {
      expect((await POST(request({ orderId: "one", extension }))).status).toBe(400);
    }
    expect((await POST(request({ orderId: "../other", extension: "jpg" }))).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
