import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ verify: vi.fn(), get: vi.fn(), set: vi.fn(), db: vi.fn(), rate: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ verifyAdmin: async (header: string) => header === "Bearer admin" ? { uid: "admin" } : null, adminDb: mocks.db }));
vi.mock("@/lib/documentInvoiceServer", () => ({ verifyInvoiceProcessor: mocks.verify }));
vi.mock("@/lib/audit", () => ({ auditLog: vi.fn() }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: mocks.rate, tooManyRequests: () => new Response("limited", { status: 429 }) }));
import { GET, POST } from "@/app/api/admin/accounting/invoice-reader/route";
const request = (body?: unknown, role = "admin") => new Request("https://example.com/api/admin/accounting/invoice-reader", { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + role, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
beforeEach(() => { vi.clearAllMocks(); mocks.rate.mockResolvedValue({ ok: true }); mocks.db.mockReturnValue({ doc: () => ({ get: mocks.get, set: mocks.set }) }); mocks.get.mockResolvedValue({ data: () => ({ enabled: false }) }); });
describe("invoice reader configuration boundary", () => {
  it("denies nonadmins before provider or database access", async () => {
    expect((await GET(request(undefined, "customer"))).status).toBe(403);
    expect((await POST(request({ enabled: true, processor: "x" }, "customer"))).status).toBe(403);
    expect(mocks.db).not.toHaveBeenCalled(); expect(mocks.verify).not.toHaveBeenCalled();
  });
  it("only saves a resource verified with the provider", async () => {
    mocks.verify.mockResolvedValue("projects/example/locations/us/processors/123");
    expect((await POST(request({ enabled: true, processor: "input" }))).status).toBe(200);
    expect(mocks.set).toHaveBeenCalledWith(expect.objectContaining({ processor: "projects/example/locations/us/processors/123", enabled: true, updatedBy: "admin" }));
  });
  it("can disable without making another provider call", async () => {
    expect((await POST(request({ enabled: false }))).status).toBe(200); expect(mocks.verify).not.toHaveBeenCalled();
  });
  it("only returns whitelisted nonsecret configuration", async () => {
    mocks.get.mockResolvedValue({ data: () => ({ enabled: true, processor: "test", privateKey: "SECRET" }) });
    const response = await GET(request()); expect(response.headers.get("Cache-Control")).toBe("private, no-store"); expect(await response.text()).not.toContain("SECRET");
  });
});
