import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: vi.fn() }));
import { isActiveSubscriber, newsletterActionHtml, normalizeNewsletterEmail, parseSubscriberFilters, subscriberId, subscriberRow } from "../newsletter";
import { confirmationIdFromToken, confirmationToken, signEmail, unsubscribeUrl, verifyUnsubscribe } from "../unsubscribe";
import { decodeSubscriberCursor, encodeSubscriberCursor } from "../newsletterServer";

beforeEach(() => {
  vi.stubEnv("UNSUBSCRIBE_SECRET", "newsletter-test-secret");
  vi.stubEnv("RESEND_API_KEY", "previous-provider-test-secret");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.example.com");
});
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("subscriber eligibility and evidence", () => {
  it("preserves old subscriptions without asserting confirmed consent", () => {
    const data = { email: "person@example.com", createdAt: { toMillis: () => 1234 } };
    expect(isActiveSubscriber(data)).toBe(true);
    expect(subscriberRow(subscriberId(data.email), data)).toMatchObject({ status: "active", locale: "es", legacy: true, createdAt: 1234, confirmedAt: null, consentVersion: null });
  });
  it.each(["pending", "unsubscribed", "suppressed", "unexpected", null])("does not opt in a %s record", status => {
    expect(isActiveSubscriber({ email: "person@example.com", status })).toBe(false);
  });
  it("requires a valid email and gives provider suppression precedence", () => {
    expect(isActiveSubscriber(undefined)).toBe(false);
    expect(isActiveSubscriber({})).toBe(false);
    expect(isActiveSubscriber({ email: "person@example.com", status: "active", suppressionReason: "complained" })).toBe(false);
  });
  it("normalizes without truncating or accepting hidden control characters", () => {
    expect(normalizeNewsletterEmail(" Person@Example.com ")).toBe("person@example.com");
    expect(subscriberId("Person+Tag@example.com")).toBe("person%2Btag%40example.com");
    for (const value of ["a".repeat(201) + "@example.com", "a\n@example.com", "person@example.com\u0000", {}, null]) expect(normalizeNewsletterEmail(value)).toBeNull();
  });
});

describe("signed unsubscribe links and opaque confirmation tokens", () => {
  it("retains old email signatures and accepts the previous provider signing key", () => {
    const old = signEmail("person@example.com", "previous-provider-test-secret");
    expect(verifyUnsubscribe("Person@Example.com", old)).toBe(true);
    expect(verifyUnsubscribe("different@example.com", old)).toBe(false);
  });
  it("binds attribution to the campaign and cannot add a campaign to a legacy link", () => {
    const campaign = "10000000-1111-2222-3333-444444444444";
    const url = new URL(unsubscribeUrl("person@example.com", "en", campaign));
    const token = url.searchParams.get("t")!;
    expect(url.searchParams.get("lang")).toBe("en");
    expect(verifyUnsubscribe("person@example.com", token, campaign)).toBe(true);
    expect(verifyUnsubscribe("person@example.com", token, "20000000-1111-2222-3333-444444444444")).toBe(false);
    expect(verifyUnsubscribe("person@example.com", token)).toBe(false);
    expect(verifyUnsubscribe("person@example.com", signEmail("person@example.com"), campaign)).toBe(false);
  });
  it("rejects forged confirmation tokens without an email in the token", () => {
    const id = "a".repeat(32), token = confirmationToken(id);
    expect(confirmationIdFromToken(token)).toBe(id);
    expect(confirmationIdFromToken(token.slice(0, -1) + (token.endsWith("a") ? "b" : "a"))).toBeNull();
    expect(confirmationIdFromToken("../../subscribers/private")).toBeNull();
    expect(token).not.toContain("@");
  });
});

describe("private, filter-bound subscriber pagination", () => {
  it("keeps email addresses opaque and rejects tampering or different filters", () => {
    const filters = parseSubscriberFilters(new URLSearchParams("status=active&locale=en&q=person"));
    const id = subscriberId("person@example.com");
    const cursor = encodeSubscriberCursor(id, filters);
    expect(cursor).not.toContain("person");
    expect(decodeSubscriberCursor(cursor, filters)).toBe(id);
    expect(() => decodeSubscriberCursor(cursor, { ...filters, locale: "es" })).toThrow();
    expect(() => decodeSubscriberCursor(cursor.slice(0, -2) + "AA", filters)).toThrow();
  });
  it("expires a cursor and validates bounded filters", () => {
    vi.useFakeTimers();
    const filters = parseSubscriberFilters(new URLSearchParams());
    const cursor = encodeSubscriberCursor("person%40example.com", filters);
    vi.advanceTimersByTime(60 * 60 * 1000 + 1);
    expect(() => decodeSubscriberCursor(cursor, filters)).toThrow();
    for (const input of ["limit=0", "limit=51", "limit=1.5", "status=confirmed", "locale=fr", "q=a%20b"]) expect(() => parseSubscriberFilters(new URLSearchParams(input))).toThrow();
  });
  it("renders explicit POST actions with escaped values and no scripts", () => {
    const html = newsletterActionHtml({ locale: "en", title: "Confirm", message: "<unsafe>", action: "/api/newsletter/confirm", button: "Confirm", fields: { token: '"><script>alert(1)</script>' } });
    expect(html).toContain('method="post"');
    expect(html).toContain('lang="en"');
    expect(html).toContain("&lt;unsafe&gt;");
    expect(html).not.toContain("<script>");
  });
});
