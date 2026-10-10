import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { requestPasswordReset } from "../requestPasswordReset";

beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true }))));
afterEach(() => vi.unstubAllGlobals());

it.each(["es", "en-US"])("requests the branded email in %s and preserves the complete return path", async locale => {
  await requestPasswordReset(" customer@example.test ", locale, "/app/pay?order=order-123#details");
  const [url, options] = vi.mocked(fetch).mock.calls[0];
  expect(url).toBe("/api/auth/password-reset");
  expect(options?.method).toBe("POST");
  expect(options?.headers).toEqual({ "Content-Type": "application/json" });
  expect(JSON.parse(options?.body as string)).toEqual({ email: "customer@example.test", locale: locale === "es" ? "es" : "en", next: "/app/pay?order=order-123#details" });
  expect(options?.signal).toBeInstanceOf(AbortSignal);
});

it("does not forward an external return destination", async () => {
  await requestPasswordReset("customer@example.test", "es", "//outside.example");
  expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]?.body as string).next).toBe("/app");
});

it.each([
  [429, {}, "auth/too-many-requests"],
  [400, { code: "auth/invalid-email" }, "auth/invalid-email"],
  [403, { code: "verification_required" }, "auth/reset-verification-required"],
  [503, { code: "verification_unavailable" }, "auth/reset-verification-required"],
  [503, { code: "auth/reset-unavailable" }, "auth/reset-unavailable"],
  [200, {}, "auth/reset-unavailable"],
] as const)("keeps a failed reset request retryable (%s)", async (status, body, code) => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json(body, { status }));
  await expect(requestPasswordReset("customer@example.test", "es", "/app")).rejects.toEqual({ code });
});

it("handles a network or timeout failure without exposing its details", async () => {
  vi.mocked(fetch).mockRejectedValueOnce(new Error("private transport detail"));
  await expect(requestPasswordReset("customer@example.test", "es", "/app")).rejects.toEqual({ code: "auth/network-request-failed" });
});

it("does not treat an HTML error page as a successful request", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(new Response("<html>Gateway error</html>", { status: 502 }));
  await expect(requestPasswordReset("customer@example.test", "es", "/app")).rejects.toEqual({ code: "auth/reset-unavailable" });
});
