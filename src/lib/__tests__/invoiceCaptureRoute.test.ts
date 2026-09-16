import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ scan: vi.fn(), rate: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ verifyAdmin: async (header: string) => header === "Bearer admin" ? { uid: "admin" } : null }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: mocks.rate, tooManyRequests: () => new Response("limited", { status: 429 }) }));
vi.mock("@/lib/invoiceCaptureServer", async importOriginal => ({ ...await importOriginal<typeof import("../invoiceCaptureServer")>(), scanPurchaseInvoice: mocks.scan }));
import { POST } from "@/app/api/admin/accounting/invoices/route";
const id = "a3ce640d-5501-46aa-a2ea-6e30abf2fd50", storagePath = `expense-receipts/invoice-${id}.jpg`;
const request = (body: unknown, role = "admin") => new Request("https://example.com/api/admin/accounting/invoices", { method: "POST", headers: { Authorization: `Bearer ${role}`, "Content-Type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
beforeEach(() => { vi.clearAllMocks(); mocks.rate.mockResolvedValue({ ok: true }); mocks.scan.mockResolvedValue({ id, status: "review" }); });
afterEach(() => vi.restoreAllMocks());
describe("invoice capture API boundary", () => {
  it.each(["customer", "editor", "kitchen", ""])('denies role "%s" before reading the document', async role => { expect((await POST(request({ id, storagePath }, role))).status).toBe(403); expect(mocks.scan).not.toHaveBeenCalled(); });
  it.each(["../other.pdf", "https://external.example/invoice.jpg", "expense-receipts/another-user.jpg"])('rejects arbitrary source "%s"', async path => { expect((await POST(request({ id, storagePath: path }))).status).toBe(400); expect(mocks.scan).not.toHaveBeenCalled(); });
  it("rejects malformed JSON with a client error", async () => { expect((await POST(request("{"))).status).toBe(400); });
  it("limits paid provider reads", async () => { mocks.rate.mockResolvedValue({ ok: false, retryAfterSec: 60 }); expect((await POST(request({ id, storagePath }))).status).toBe(429); expect(mocks.scan).not.toHaveBeenCalled(); });
  it("passes only the fixed upload identity and authenticated actor", async () => { const r = await POST(request({ id, storagePath, retry: true, actorUid: "forged" })); expect(r.status).toBe(200); expect(r.headers.get("Cache-Control")).toBe("private, no-store"); expect(mocks.scan).toHaveBeenCalledWith(id, storagePath, "admin", true); });
  it("reports backend failures without returning or logging private error contents", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.scan.mockRejectedValueOnce(Object.assign(new Error("PRIVATE invoice https://example.com/?token=SECRET"), { code: "ECONNRESET" }));
    const response = await POST(request({ id, storagePath }));
    expect(response.status).toBe(503); expect(await response.text()).not.toMatch(/PRIVATE|SECRET/);
    expect(warn).toHaveBeenCalledWith("[invoice-capture] request failed", { code: "ECONNRESET", providerStatus: 0, providerReason: "" });
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/PRIVATE|SECRET/);
  });
});
