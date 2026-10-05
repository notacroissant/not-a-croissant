import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocked = vi.hoisted(() => ({
  profile: {} as Record<string, unknown>,
  create: vi.fn(async () => {}),
  token: vi.fn(async (uid: string) => `token-${uid}`),
  account: vi.fn(async () => ({ disabled: false, email: undefined as string | undefined, providerData: [] as unknown[] })),
}));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => ({ doc: () => ({ get: async () => ({ data: () => mocked.profile }), create: mocked.create }) }),
  adminAuth: () => ({ createCustomToken: mocked.token, getUser: mocked.account }),
}));
import { startGuest } from "../guest";
const contact = { name: "Test Guest", email: "guest@example.com", phone: "2125550101", locale: "en" };
beforeEach(() => {
  vi.clearAllMocks();
  mocked.profile = { guest: true, role: "customer", name: contact.name, guestContactEmail: contact.email, phone: contact.phone };
  mocked.account.mockResolvedValue({ disabled: false, email: undefined, providerData: [] });
});
describe("authenticated guest checkout retries", () => {
  it("reuses the same guest identity for the same contact", async () => {
    expect(await startGuest(contact, "guest-existing")).toEqual({ customToken: "token-guest-existing" });
    expect(mocked.token).toHaveBeenCalledWith("guest-existing", { guest: true });
    expect(mocked.create).not.toHaveBeenCalled();
  });
  it("never recovers a session using an email without an authenticated UID", async () => {
    await startGuest(contact);
    expect(mocked.create).toHaveBeenCalledTimes(1);
    expect(mocked.account).not.toHaveBeenCalled();
    expect(mocked.token.mock.calls[0][0]).not.toBe("guest-existing");
  });
  it("keeps changed contacts separate from previous order access", async () => {
    await startGuest({ ...contact, email: "another@example.com" }, "guest-existing");
    expect(mocked.create).toHaveBeenCalledTimes(1);
    expect(mocked.token.mock.calls[0][0]).not.toBe("guest-existing");
  });
  it("does not mint a guest token for an existing staff profile", async () => {
    mocked.profile.role = "admin";
    await startGuest(contact, "staff-account");
    expect(mocked.token.mock.calls[0][0]).not.toBe("staff-account");
  });
  it.each([
    { disabled: true, email: undefined, providerData: [] },
    { disabled: false, email: "guest@example.com", providerData: [] },
    { disabled: false, email: undefined, providerData: [{ providerId: "google.com" }] },
  ])("refuses to resume a disabled or linked guest identity", async account => {
    mocked.account.mockResolvedValue(account);
    await expect(startGuest(contact, "guest-existing")).rejects.toThrow("no longer available");
    expect(mocked.token).not.toHaveBeenCalled();
  });
});
