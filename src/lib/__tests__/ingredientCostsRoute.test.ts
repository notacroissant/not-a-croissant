import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ data: vi.fn(), mutate: vi.fn(), rate: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ verifyAdmin: async (h: string) => h === "Bearer admin" ? { uid: "admin" } : null }));
vi.mock("@/lib/ingredientCostsServer", () => ({ ingredientData: mocks.data, mutateIngredient: mocks.mutate, IngredientError: class extends Error {} }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: mocks.rate, tooManyRequests: () => new Response("limited", { status: 429 }) }));
import { GET, POST } from "@/app/api/admin/accounting/ingredients/route";
const req = (body?: unknown, role = "admin") => new Request("https://example.com/api/admin/accounting/ingredients", { method: body ? "POST" : "GET", headers: { Authorization: "Bearer " + role, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
beforeEach(() => { vi.clearAllMocks(); mocks.rate.mockResolvedValue({ ok: true }); mocks.data.mockResolvedValue({ ingredients: [], links: [], complete: true }); mocks.mutate.mockResolvedValue({ id: "test" }); });
describe("ingredient API authorization", () => {
  it.each(["customer", "kitchen", "editor", ""])('denies %s before accessing costs', async role => {
    expect((await GET(req(undefined, role))).status).toBe(403); expect((await POST(req({ action: "create" }, role))).status).toBe(403);
    expect(mocks.data).not.toHaveBeenCalled(); expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it("does not publicly cache costs and uses the authenticated actor", async () => {
    expect((await GET(req())).headers.get("Cache-Control")).toBe("private, no-store");
    await POST(req({ action: "create", actor: "forged" })); expect(mocks.mutate).toHaveBeenCalledWith(expect.any(Object), { uid: "admin" });
  });
  it("rejects malformed inputs and limits writes", async () => {
    expect((await POST(req([]))).status).toBe(400);
    mocks.rate.mockResolvedValue({ ok: false, retryAfterSec: 60 }); expect((await POST(req({ action: "create" }))).status).toBe(429); expect(mocks.mutate).not.toHaveBeenCalled();
  });
  it("does not return database errors with private invoice contents", async () => {
    mocks.mutate.mockRejectedValue(new Error("PRIVATE")); const res = await POST(req({ action: "create" })); expect(res.status).toBe(503); expect(await res.text()).not.toContain("PRIVATE");
  });
});
