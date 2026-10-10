import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { passwordResetActionLink, passwordResetConfig, passwordResetContinueUrl, passwordResetRequest, validatePasswordResetLink } from "../passwordReset";

const origin = "https://nac-test.firebaseapp.com";
const generated = `${origin}/__/auth/action?mode=resetPassword&oobCode=mock_code-123&apiKey=fake-key`;
const input = { locale: "en" as const, next: "/app/pay?order=order-test#payment" };

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("FIREBASE_ADMIN_PROJECT_ID", "nac-test");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "nac-test");
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "nac-test.firebaseapp.com");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://shop.example.com");
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe("password recovery input", () => {
  it("normalizes the recipient and preserves a full internal payment destination", () => {
    expect(passwordResetRequest({ email: " Customer+test@Example.com ", ...input })).toEqual({ email: "customer+test@example.com", ...input });
    expect(passwordResetRequest({ email: "customer@example.com", locale: "fr" })).toEqual({ email: "customer@example.com", locale: "es", next: "/app" });
  });
  it.each([null, [], {}, { email: 4 }, { email: "" }, { email: "bad" }, { email: "two@@example.com" }, { email: "Name <customer@example.com>" }, { email: "a\u0000@example.com" }, { email: "a".repeat(245) + "@example.com" }])("rejects malformed email input without calling Firebase: %j", body => {
    expect(passwordResetRequest(body)).toBeNull();
  });
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/app\nLocation:evil", "javascript:alert(1)", "/" + "a".repeat(2048), null])("discards unsafe or excessive continuation input: %j", next => {
    expect(passwordResetRequest({ email: "customer@example.com", next })?.next).toBe("/app");
  });
});

describe("Firebase action link validation", () => {
  it("keeps the existing Firebase handler and replaces untrusted language/continuation", () => {
    const config = passwordResetConfig();
    const link = passwordResetActionLink(`${generated}&lang=fr&continueUrl=https://evil.example&extra=discard-me`, input, config);
    const url = new URL(link), continuation = new URL(url.searchParams.get("continueUrl")!);
    expect(url.origin + url.pathname).toBe(`${origin}/__/auth/action`);
    expect(url.searchParams.get("mode")).toBe("resetPassword");
    expect(url.searchParams.get("oobCode")).toBe("mock_code-123");
    expect(url.searchParams.get("apiKey")).toBe("fake-key");
    expect(url.searchParams.get("lang")).toBe("en");
    expect(url.searchParams.has("extra")).toBe(false);
    expect(url.hash).toBe("");
    expect(continuation.origin + continuation.pathname).toBe("https://shop.example.com/login");
    expect(continuation.searchParams.get("next")).toBe(input.next);
    expect(link).not.toContain("evil.example");
    expect(validatePasswordResetLink(link, "en")).toBe(true);
    expect(validatePasswordResetLink(link, "es")).toBe(false);
  });
  it("accepts only the explicitly configured custom Auth origin in addition to the project default", () => {
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "auth.shop.example.com");
    const config = passwordResetConfig();
    expect(validatePasswordResetLink(passwordResetActionLink(generated, input, config), "en")).toBe(true);
    const custom = generated.replace(origin, "https://auth.shop.example.com");
    expect(validatePasswordResetLink(passwordResetActionLink(custom, input, config), "en")).toBe(true);
    expect(() => passwordResetActionLink(generated.replace(origin, "https://other-project.firebaseapp.com"), input, config)).toThrow("Invalid password recovery link.");
  });
  it.each([
    "not-a-url",
    generated.replace(origin, "https://nac-test.firebaseapp.com.evil.example"),
    generated.replace(origin, "http://nac-test.firebaseapp.com"),
    generated.replace(origin, "https://nac-test.firebaseapp.com:444"),
    generated.replace(origin, "https://someone:password@nac-test.firebaseapp.com"),
    generated.replace("/__/auth/action", "/another-handler"),
    generated.replace("resetPassword", "verifyEmail"),
    generated + "&mode=resetPassword",
    generated.replace("mock_code-123", ""),
    generated.replace("mock_code-123", "%0asecret"),
    generated + "&oobCode=another-code",
    generated.replace("&apiKey=fake-key", ""),
    generated + "&apiKey=another-key",
    generated + "#oobCode=other-code",
  ])("rejects malformed or foreign generated actions with a sanitized error", raw => {
    expect(() => passwordResetActionLink(raw, input, passwordResetConfig())).toThrow("Invalid password recovery link.");
    expect(validatePasswordResetLink(raw, "en")).toBe(false);
  });
  it.each([
    "https://evil.example/login?next=%2Fapp",
    "https://shop.example.com/app?next=%2Fapp",
    "https://shop.example.com/login?next=https%3A%2F%2Fevil.example",
    "https://shop.example.com/login?next=%2F%2Fevil.example",
    "https://shop.example.com/login?next=%2Fapp&extra=1",
  ])("does not let the sender accept an unsafe continuation", continuation => {
    const link = new URL(passwordResetActionLink(generated, input, passwordResetConfig()));
    link.searchParams.set("continueUrl", continuation);
    expect(validatePasswordResetLink(link.toString(), "en")).toBe(false);
  });
  it("rejects ambiguous or extra parameters at the mail boundary", () => {
    const link = passwordResetActionLink(generated, input, passwordResetConfig());
    for (const extra of ["&lang=en", "&continueUrl=https://evil.example", "&link=https://evil.example"]) expect(validatePasswordResetLink(link + extra, "en")).toBe(false);
  });
});

describe("password recovery configuration", () => {
  it("supports a bare site domain and never uses the caller's host for continuation", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "shop.example.com/");
    expect(passwordResetContinueUrl("//evil.example", passwordResetConfig())).toBe("https://shop.example.com/login?next=%2Fapp");
  });
  it.each([
    ["NEXT_PUBLIC_SITE_URL", "http://shop.example.com"],
    ["NEXT_PUBLIC_SITE_URL", "https://user:pass@shop.example.com"],
    ["NEXT_PUBLIC_SITE_URL", "https://shop.example.com/path"],
    ["NEXT_PUBLIC_SITE_URL", "https://shop.example.com/?query=value"],
    ["NEXT_PUBLIC_SITE_URL", "https://shop.example.com/#fragment"],
    ["FIREBASE_ADMIN_PROJECT_ID", ""],
    ["NEXT_PUBLIC_FIREBASE_PROJECT_ID", "another-project"],
    ["NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "auth.example.com/path"],
    ["NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "user:pass@auth.example.com"],
    ["FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099"],
  ])("rejects unsafe or inconsistent %s configuration", (key, value) => {
    vi.stubEnv(key, value);
    expect(() => passwordResetConfig()).toThrow("Password recovery is not configured.");
    expect(validatePasswordResetLink(generated, "en")).toBe(false);
  });
  it("allows an explicitly configured loopback emulator only with a development demo project", () => {
    vi.stubEnv("FIREBASE_ADMIN_PROJECT_ID", "demo-nac-reset");
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "demo-nac-reset");
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", "demo-nac-reset.firebaseapp.com");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "http://localhost:3000");
    vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099");
    const emulator = generated.replace(origin + "/__/auth/action", "http://127.0.0.1:9099/emulator/action");
    const config = passwordResetConfig();
    expect(validatePasswordResetLink(passwordResetActionLink(emulator, input, config), "en")).toBe(true);
    expect(() => passwordResetActionLink(generated, input, config)).toThrow("Invalid password recovery link.");
    vi.stubEnv("NODE_ENV", "production");
    expect(() => passwordResetConfig()).toThrow("Password recovery is not configured.");
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv("VERCEL_ENV", "production");
    expect(() => passwordResetConfig()).toThrow("Password recovery is not configured.");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "evil.example:9099");
    expect(() => passwordResetConfig()).toThrow("Password recovery is not configured.");
  });
});
