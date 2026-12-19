import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testOrderLinkKey } from "./orderLinkTestSupport";

const mocks = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  send: vi.fn(),
  bearer: vi.fn(),
  mint: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "test", rateLimit: async () => ({ ok: true }) }));
vi.mock("@/lib/email", () => ({ sendOrderVerificationCode: mocks.send }));
vi.mock("@/lib/firebase/admin", () => ({
  adminAuth: () => ({ createCustomToken: mocks.mint }),
  adminDb: () => ({
    doc: (path: string) => ({ id: path.split("/").at(-1), path, get: async () => ({ data: () => mocks.docs.get(path) }) }),
    runTransaction: async (fn: (tx: unknown) => unknown) => fn({
      get: (ref: { get: () => unknown }) => ref.get(),
      set: (ref: { path: string }, value: Record<string, unknown>) => mocks.docs.set(ref.path, value),
      update: (ref: { path: string }, value: Record<string, unknown>) => mocks.docs.set(ref.path, { ...mocks.docs.get(ref.path), ...value }),
    }),
  }),
  verifyBearer: mocks.bearer,
}));

import { POST } from "@/app/api/guest/access/route";
import { guestHash } from "../guest";

const origin = "https://www.notacroissant.com";
const token = "a".repeat(43), anotherToken = "b".repeat(43);
const email = "customer@example.test";
const order = { orderNum: "TEST-NOT", userId: "guest_a", customerName: "Test Buyer", customerEmail: email,
  customerPhone: "2125550123", status: 2, paymentStatus: "paid", fulfillment: "pickup", totalCents: 3000 };
const request = (body: Record<string, unknown> = {}, cookie = "") => new Request(origin + "/api/guest/access", {
  method: "POST", headers: { Origin: origin, Cookie: cookie }, body: JSON.stringify({ token, ...body }),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("ORDER_LINK_VERIFICATION_SECRET", testOrderLinkKey);
  vi.stubEnv("PRIVATE_PICKUP_ADDRESS", "10 Private Example St, New York, NY");
  mocks.docs.clear();
  mocks.docs.set("orders/one", order);
  mocks.docs.set("orders/two", { ...order, orderNum: "SECOND" });
  for (const [id, secret] of [["one", token], ["two", anotherToken]]) {
    mocks.docs.set(`guestAccess/${guestHash(secret)}`, { orderId: id, userId: order.userId, email, expiresAt: Date.now() + 86_400_000 });
  }
  mocks.send.mockResolvedValue(true);
  mocks.bearer.mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());

it("limits the old guest URL to tracking and never mints a guest session", async () => {
  const response = await POST(request());
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({ verified: false, canVerify: true,
    tracking: { orderNum: "TEST-NOT", status: 2, fulfillment: "pickup", cancelled: false } });
  expect((await POST(request({ action: "open" }))).status).toBe(403);
  expect(mocks.mint).not.toHaveBeenCalled();
});

it("uses a one-time code sent to the saved address and keeps privacy scoped to this order", async () => {
  expect((await POST(request({ action: "send-code", email: "other@example.test", locale: "en" }))).status).toBe(200);
  const [recipient, code, locale] = mocks.send.mock.calls[0];
  expect([recipient, locale]).toEqual([email, "en"]);
  expect(code).toMatch(/^\d{6}$/);
  expect((await POST(request({ action: "verify-code", token: anotherToken, code }))).status).toBe(403);

  const verified = await POST(request({ action: "verify-code", code }));
  expect(verified.status).toBe(200);
  const header = verified.headers.get("set-cookie")!;
  expect(header).toMatch(/HttpOnly/i);
  expect(header).toMatch(/Secure/i);
  expect(header).toMatch(/SameSite=strict/i);
  const cookie = header.split(";")[0];
  expect((await POST(request({ action: "verify-code", code }))).status).toBe(403);

  const details = await (await POST(request({}, cookie))).json();
  expect(details).toMatchObject({ verified: true, order: { orderNum: order.orderNum, pickupDetails: { address: "10 Private Example St, New York, NY" } } });
  expect(details.order).not.toHaveProperty("customerPhone");
  expect(await (await POST(request({ token: anotherToken }, cookie))).json()).toMatchObject({ verified: false, tracking: { orderNum: "SECOND" } });
  expect((await POST(request({ action: "open" }, cookie))).status).toBe(403);
  expect(mocks.mint).not.toHaveBeenCalled();
});

it("does not sign order links with the email provider API key", async () => {
  vi.stubEnv("ORDER_LINK_VERIFICATION_SECRET", "");
  vi.stubEnv("RESEND_API_KEY", "test-email-key-must-not-sign-cookies");
  const response = await POST(request({ action: "send-code" }));
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ code: "VERIFICATION_UNAVAILABLE" });
  expect(mocks.send).not.toHaveBeenCalled();
});

it("allows the already authenticated owner to open their order without exchanging the URL for authentication", async () => {
  mocks.bearer.mockResolvedValue({ uid: order.userId, guest: true });
  expect(await (await POST(request({ action: "open" }))).json()).toEqual({ orderId: "one" });
  expect(mocks.mint).not.toHaveBeenCalled();
  mocks.bearer.mockResolvedValue({ uid: "other", email, email_verified: true });
  expect((await POST(request({ action: "open" }))).status).toBe(403);
  expect(mocks.docs.get("orders/one")?.userId).toBe(order.userId);
});

it("limits guest delivery photos to a verified, delivered order", async () => {
  const at = Date.now();
  mocks.docs.set("orders/one", { ...order, status: 4, fulfillment: "delivery", statusEditedAt: at, deliveryPhotoAt: at });
  mocks.docs.set("deliveryPhotos/one", { at, expiresAt: at + 100000, bytes: Buffer.from("sample") });
  const action = "delivery-photo";
  expect((await POST(request({ action }))).status).toBe(403);
  await POST(request({action:"send-code", locale:"en"}));
  const verified = await POST(request({action:"verify-code", code: mocks.send.mock.calls[0][1]}));
  const cookie = verified.headers.get("set-cookie")!.split(";")[0];
  expect((await POST(request({ action }, cookie))).status).toBe(200);
  expect((await POST(request({ action, token: anotherToken }, cookie))).status).toBe(403);
});
