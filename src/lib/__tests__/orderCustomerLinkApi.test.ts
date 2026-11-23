import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ order: {} as Record<string, unknown> | undefined, profile: {} as Record<string, unknown> | undefined,
  update: vi.fn(), guest: vi.fn(), issue: vi.fn(), limit: vi.fn(), audit: vi.fn(async () => {}) }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({
  verifyAdmin: async (value: string | null) => value === "Bearer admin" ? { uid: "staff", email: "staff@example.test" } : null,
  adminDb: () => ({
    doc: (path: string) => ({ path, get: async () => ({ data: () => path.startsWith("orders/") ? m.order : m.profile }) }),
    runTransaction: async (fn: (tx: unknown) => unknown) => fn({
      get: (ref: { get: () => unknown }) => ref.get(),
      update: m.update,
    }),
  }),
}));
vi.mock("@/lib/guest", () => ({ guestLinkForEmail: (...args: unknown[]) => m.guest(...args) }));
vi.mock("@/lib/manualOrderLink", async importOriginal => {
  const original = await importOriginal<typeof import("../manualOrderLink")>();
  return { ...original, issueManualOrderLink: (...args: unknown[]) => m.issue(...args) };
});
vi.mock("@/lib/site", () => ({ siteBaseUrl: () => "https://www.notacroissant.com" }));
vi.mock("@/lib/rateLimit", () => ({ rateLimit: (...args: unknown[]) => m.limit(...args) }));
vi.mock("@/lib/audit", () => ({ auditLog: (...args: unknown[]) => m.audit(...args as []), actorFrom: () => ({ uid: "staff" }) }));
import { POST } from "@/app/api/admin/orders/customer-link/route";
import { ManualLinkError } from "../manualOrderLink";
const base = "https://www.notacroissant.com";
const req = (body: unknown, auth = "Bearer admin", origin = base) => new Request(`${base}/api/admin/orders/customer-link`, {
  method: "POST", headers: { "Content-Type": "application/json", Authorization: auth, Origin: origin }, body: JSON.stringify(body),
});
beforeEach(() => {
  vi.clearAllMocks();
  m.order = { userId: "manual", source: "manual", customerEmail: "client@example.com", locale: "es" };
  m.profile = { role: "customer", guest: false };
  m.limit.mockResolvedValue({ ok: true });
  m.issue.mockResolvedValue({ url: `${base}/complete-order#order-1.${"a".repeat(43)}`, expiresAt: Date.now() + 86_400_000 });
  m.guest.mockResolvedValue(`${base}/guest#${"b".repeat(43)}`);
});
it("requires admin access and rejects invalid IDs and cross-origin requests", async () => {
  expect((await POST(req({ orderId: "order-1" }, "Bearer customer"))).status).toBe(403);
  expect((await POST(req({ orderId: "../other" }))).status).toBe(400);
  expect((await POST(req({ orderId: "order-1" }, "Bearer admin", "https://example.com"))).status).toBe(403);
  expect(m.issue).not.toHaveBeenCalled(); expect(m.guest).not.toHaveBeenCalled();
});
it("creates an order-scoped manual link without rotating by default or logging its secret", async () => {
  const res = await POST(req({ orderId: "order-1" })), data = await res.json();
  expect(res.status).toBe(200); expect(res.headers.get("Cache-Control")).toBe("no-store");
  expect(data).toMatchObject({ orderId: "order-1", kind: "manual", locale: "es" });
  expect(new URL(data.url).searchParams.get("lang")).toBe("es");
  expect(m.issue).toHaveBeenCalledWith("order-1", false);
  expect(JSON.stringify(m.audit.mock.calls)).not.toContain("a".repeat(43));
});
it("returns an existing-link conflict and only requests rotation explicitly", async () => {
  m.issue.mockRejectedValueOnce(new ManualLinkError("Already active", 409, "LINK_EXISTS"));
  const res = await POST(req({ orderId: "order-1" }));
  expect(res.status).toBe(409); expect(await res.json()).toMatchObject({ code: "LINK_EXISTS" });
  await POST(req({ orderId: "order-1", replaceExisting: true }));
  expect(m.issue).toHaveBeenLastCalledWith("order-1", true);
});
it("reuses the established guest-access flow for a guest order", async () => {
  m.order = { userId: "guest-one", source: "app", customerEmail: "client@example.com", locale: "en" };
  m.profile = { guest: true, role: "customer" };
  const data = await (await POST(req({ orderId: "order-1" }))).json();
  expect(data.kind).toBe("guest"); expect(new URL(data.url).pathname).toBe("/guest");
  expect(m.guest).toHaveBeenCalledWith("order-1", "client@example.com"); expect(m.issue).not.toHaveBeenCalled();
});
it("requires the customer's own login for registered orders rather than granting account access", async () => {
  m.order = { userId: "customer-one", source: "app", customerEmail: "client@example.com", locale: "es" };
  const data = await (await POST(req({ orderId: "order-1" }))).json();
  const url = new URL(data.url);
  expect(data.kind).toBe("account"); expect(url.pathname).toBe("/login");
  expect(url.searchParams.get("next")).toBe("/app/orders?order=order-1&lang=es");
  expect(m.guest).not.toHaveBeenCalled(); expect(m.issue).not.toHaveBeenCalled();
});
it("does not create a link for a missing order, a staff account, or a mismatched guest", async () => {
  m.order = undefined; expect((await POST(req({ orderId: "order-1" }))).status).toBe(404);
  m.order = { userId: "staff", source: "app" }; m.profile = { role: "admin" };
  expect((await POST(req({ orderId: "order-1" }))).status).toBe(409);
  m.profile = { role: "customer", guest: true }; m.order.customerEmail = "client@example.com"; m.guest.mockResolvedValueOnce(null);
  expect((await POST(req({ orderId: "order-1" }))).status).toBe(409);
});
it("keeps issuance rate-limited", async () => {
  m.limit.mockResolvedValueOnce({ ok: false });
  expect((await POST(req({ orderId: "order-1" }))).status).toBe(429);
  expect(m.issue).not.toHaveBeenCalled();
});

it("lets an admin add or correct a manual order's verification email without issuing a link", async () => {
  m.order!.customerEmail = null;
  const body = { orderId: "order-1", action: "set-verification-email", previousEmail: "", email: " New@example.test " };
  expect((await POST(req(body, "Bearer customer"))).status).toBe(403);
  const response = await POST(req(body));
  expect(response.status).toBe(200);
  expect(m.update).toHaveBeenCalledWith(expect.objectContaining({ path: "orders/order-1" }), { customerEmail: "new@example.test" });
  expect(m.issue).not.toHaveBeenCalled();
  expect(JSON.stringify(m.audit.mock.calls)).not.toContain("new@example.test");
});

it("blocks stale staff changes and prevents this action on an online order", async () => {
  const body = { orderId: "order-1", action: "set-verification-email", previousEmail: "", email: "new@example.test" };
  expect((await POST(req(body))).status).toBe(409);
  m.order = { userId: "customer", source: "app" };
  expect((await POST(req(body))).status).toBe(409);
  expect(m.update).not.toHaveBeenCalled();
});
