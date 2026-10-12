import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ docs: [] as { data: () => Record<string, unknown>; ref: { delete: ReturnType<typeof vi.fn> } }[], role: "admin", send: vi.fn(), deleted: vi.fn() }));
vi.mock("web-push", () => ({ default: { sendNotification: state.send } }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => ({ collection: () => ({ get: async () => ({ docs: state.docs }) }), doc: () => ({ get: async () => ({ data: () => ({ role: state.role }) }) }) }) }));
import { dispatchWebPush, parsePushSubscription } from "../adminWebPush";
const subscription = { endpoint: "https://web.push.apple.com/a", keys: { p256dh: "a".repeat(87), auth: "b".repeat(22) } };
beforeEach(() => { vi.stubEnv("WEB_PUSH_PUBLIC_KEY", "test"); vi.stubEnv("WEB_PUSH_PRIVATE_KEY", "test"); state.role = "admin"; state.send.mockReset(); state.deleted.mockReset(); state.docs = [{ data: () => ({ uid: "one", subscription }), ref: { delete: state.deleted } }]; });
afterEach(() => vi.unstubAllEnvs());
describe("mobile notification delivery", () => {
  it("does not send to a teammate whose admin access was revoked", async () => {
    state.role = "customer"; await dispatchWebPush("New order", "Order");
    expect(state.send).not.toHaveBeenCalled(); expect(state.deleted).toHaveBeenCalled();
  });
  it("removes an expired endpoint but retains subscriptions after temporary failures", async () => {
    state.send.mockRejectedValueOnce({ statusCode: 410 }); await dispatchWebPush("Order", "Body"); expect(state.deleted).toHaveBeenCalledTimes(1);
    state.deleted.mockReset(); state.send.mockRejectedValueOnce({ statusCode: 503 }); await dispatchWebPush("Order", "Body"); expect(state.deleted).not.toHaveBeenCalled();
  });
  it("sends to all devices and restricts the click destination", async () => {
    state.docs.push({ data: () => ({ uid: "two", subscription }), ref: { delete: state.deleted } });
    state.send.mockResolvedValue({}); expect(await dispatchWebPush("Order", "Body", { url: "https://evil.test" })).toEqual({ sent: 2, failed: 0 });
    expect(JSON.parse(state.send.mock.calls[0][1]).url).toBe("/app/admin");
  });
  it("rejects malformed keys and unexpected endpoint hosts", () => {
    expect(parsePushSubscription(subscription)).toEqual(subscription);
    expect(parsePushSubscription({ ...subscription, endpoint: "https://localhost/a" })).toBeNull();
    expect(parsePushSubscription({ ...subscription, keys: { p256dh: "short", auth: "a" } })).toBeNull();
  });
});
