import { beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ admin: vi.fn(), prepare: vi.fn(), finalize: vi.fn(), read: vi.fn(), limit: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ verifyAdmin: state.admin }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: state.limit }));
vi.mock("@/lib/accountingReceiptServer", () => ({
  AccountingReceiptError: class extends Error { constructor(message: string, public status = 400) { super(message); } },
  prepareAccountingReceipt: state.prepare, finalizeAccountingReceipt: state.finalize, readPrivateReceipt: state.read,
}));
import { GET, POST } from "@/app/api/admin/accounting/receipts/route";
const url = "https://example.test/api/admin/accounting/receipts";
beforeEach(() => { vi.clearAllMocks(); state.admin.mockResolvedValue({ uid: "admin" }); state.limit.mockResolvedValue({ ok: true }); });
it("rejects unauthenticated and non-admin callers before any document or storage access", async () => {
  state.admin.mockResolvedValue(null);
  expect((await GET(new Request(`${url}?kind=receipt&id=test`))).status).toBe(403);
  expect((await POST(new Request(url, { method: "POST", body: "{}" }))).status).toBe(403);
  expect(state.read).not.toHaveBeenCalled(); expect(state.prepare).not.toHaveBeenCalled(); expect(state.limit).not.toHaveBeenCalled();
});
it("serves an authenticated download as an uncached attachment with nosniff", async () => {
  state.read.mockResolvedValue({ bytes: Buffer.from("%PDF-1.7 fixture"), contentType: "application/pdf", filename: "comprobante-test.pdf" });
  const response = await GET(new Request(`${url}?kind=invoice&id=test`, { headers: { Authorization: "Bearer admin-token" } }));
  expect(state.admin).toHaveBeenCalledWith("Bearer admin-token");
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="comprobante-test.pdf"');
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(response.headers.get("Content-Security-Policy")).toContain("sandbox");
  expect(await response.text()).toBe("%PDF-1.7 fixture");
});
it("does not expose storage errors and rejects malformed requests", async () => {
  state.read.mockRejectedValue(new Error("secret bucket token=PRIVATE"));
  const response = await GET(new Request(`${url}?kind=receipt&id=test`));
  expect(response.status).toBe(503); expect(await response.text()).not.toContain("PRIVATE");
  expect((await POST(new Request(url, { method: "POST", body: "{" }))).status).toBe(400);
  expect((await POST(new Request(url, { method: "POST", body: "[]" }))).status).toBe(400);
  expect((await POST(new Request(url, { method: "POST", body: JSON.stringify({ action: "erase" }) }))).status).toBe(400);
});
it("rate limits uploads and ignores any caller-supplied actor id", async () => {
  state.prepare.mockResolvedValue({ id: "test", storagePath: "expense-receipts/test.jpg" });
  await POST(new Request(url, { method: "POST", body: JSON.stringify({ action: "prepare", id: "test", kind: "receipt", contentType: "image/jpeg", actorUid: "victim" }) }));
  expect(state.prepare).toHaveBeenCalledWith("test", "image/jpeg", "receipt", "admin");
  state.limit.mockResolvedValue({ ok: false, retryAfterSec: 60 });
  const response = await POST(new Request(url, { method: "POST", body: "{}" }));
  expect(response.status).toBe(429); expect(response.headers.get("Retry-After")).toBe("60");
});
