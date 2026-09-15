import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({
  verify: vi.fn(), getUser: vi.fn(), getUserByEmail: vi.fn(), getUsers: vi.fn(),
  get: vi.fn(), set: vi.fn(), audit: vi.fn(),
}));
vi.mock("@/lib/firebase/admin", () => ({
  verifyAdmin: m.verify, isAdminEmail: () => false, isDriverEmail: () => false,
  adminAuth: () => m,
  adminDb: () => ({
    collection: () => {
      const q = { where: () => q, limit: () => q, get: async () => ({ docs: [], size: 0 }) };
      return q;
    },
    doc: () => ({ get: m.get }),
    runTransaction: async (fn: (tx: unknown) => unknown) => fn({ get: m.get, set: m.set }),
  }),
}));
vi.mock("@/lib/audit", () => ({ auditLog: m.audit, actorFrom: () => ({ uid: "owner" }) }));
import { GET, POST } from "../route";
const account = { uid: "person", email: "person@example.com", displayName: "Person", disabled: false, metadata: { creationTime: "2026-01-01" } };
beforeEach(() => {
  vi.resetAllMocks();
  m.verify.mockResolvedValue({ uid: "owner" });
  m.get.mockResolvedValue({ exists: false, data: () => undefined });
  m.getUser.mockResolvedValue(account);
  m.getUserByEmail.mockResolvedValue(account);
  m.getUsers.mockResolvedValue({ users: [] });
});
const post = () => POST(new Request("https://example.com/api/admin/team", { method: "POST", body: JSON.stringify({ uid: "person", role: "kitchen" }) }));
it("finds an Auth account without a Firestore profile, without writing", async () => {
  const response = await GET(new Request("https://example.com/api/admin/team?q=Person%40example.com"));
  expect((await response.json()).results).toEqual([expect.objectContaining({ uid: "person", email: account.email, role: "customer" })]);
  expect(m.set).not.toHaveBeenCalled();
});
it("finds the current Auth email when the cached email differs", async () => {
  m.get.mockResolvedValue({ exists: true, data: () => ({ email: "old@example.com", role: "editor" }) });
  const response = await GET(new Request("https://example.com/api/admin/team?q=person%40example.com"));
  expect((await response.json()).results[0]).toMatchObject({ email: account.email, role: "editor" });
});
it("seeds a missing profile only when an admin assigns a role", async () => {
  expect((await post()).status).toBe(200);
  expect(m.set.mock.calls[0][1]).toMatchObject({ uid: "person", email: account.email, role: "kitchen" });
});
it("does not overwrite existing profile data", async () => {
  m.get.mockResolvedValue({ exists: true, data: () => ({ role: "customer", name: "Custom" }) });
  expect((await post()).status).toBe(200);
  expect(m.set.mock.calls[0][1]).not.toHaveProperty("name");
});
it("refuses disabled accounts", async () => {
  m.getUser.mockResolvedValue({ ...account, disabled: true });
  expect((await post()).status).toBe(400);
  expect(m.set).not.toHaveBeenCalled();
});
it("does not disguise Auth service failures as missing users", async () => {
  m.getUserByEmail.mockRejectedValue({ code: "auth/internal-error" });
  await expect(GET(new Request("https://example.com/api/admin/team?q=person%40example.com"))).rejects.toMatchObject({ code: "auth/internal-error" });
});
it("requires admin access", async () => {
  m.verify.mockResolvedValue(null);
  expect((await post()).status).toBe(403);
  expect(m.set).not.toHaveBeenCalled();
});
it("still protects the last admin using the transactional role", async () => {
  m.get.mockResolvedValueOnce({ exists: true, data: () => ({ role: "customer" }) })
    .mockResolvedValueOnce({ exists: true, data: () => ({ role: "admin" }) })
    .mockResolvedValueOnce({ size: 1 });
  expect((await post()).status).toBe(409);
  expect(m.set).not.toHaveBeenCalled();
});
