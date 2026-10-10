import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const forbidden = vi.hoisted(() => ({ tracked: vi.fn(), cloud: vi.fn() }));
vi.mock("../emailDelivery", () => ({ sendTrackedEmail: forbidden.tracked }));
vi.mock("../firebase/admin", () => ({ adminDb: forbidden.cloud }));
vi.mock("../guest", () => ({ guestLinkForEmail: vi.fn(async () => null) }));
vi.mock("../correosServer", () => ({ correoApagado: vi.fn(async () => false) }));

import * as ordinaryEmail from "../email";
import { passwordResetActionLink, passwordResetConfig } from "../passwordReset";
import { isPasswordResetMailConfigured, passwordResetEmail, sendPasswordResetMail } from "../passwordResetEmail";
import type { Locale } from "../i18n";

const RECIPIENT = "test-recipient@example.test";
const SECRET = "FAKE_RECOVERY_CODE_NEVER_VALID";
const KEY = "re_FAKE_API_KEY_NEVER_VALID";
const PROJECT = "demo-password-email";
const SITE = "https://www.notacroissant.com";
const fetchMock = vi.fn<typeof fetch>();
// Keep server-only modules in Vitest's Node environment. This existing runtime
// dependency parses the HTML without fetching images or running scripts.
const { JSDOM } = createRequire(import.meta.url)("jsdom") as { JSDOM: new (html: string) => { window: { document: Document } } };

function link(locale: Locale = "es", next = "/app") {
  const generated = `https://${PROJECT}.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=${SECRET}&apiKey=FAKE_PUBLIC_FIREBASE_KEY`;
  return passwordResetActionLink(generated, { locale, next }, passwordResetConfig());
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", SITE);
  vi.stubEnv("FIREBASE_ADMIN_PROJECT_ID", PROJECT);
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", PROJECT);
  vi.stubEnv("NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", `${PROJECT}.firebaseapp.com`);
  vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", "");
  vi.stubEnv("RESEND_API_KEY", KEY);
  vi.stubEnv("RESEND_FROM", "Previous display name <noreply@notacroissant.com>");
  vi.stubEnv("RESEND_REPLY_TO", "support@notacroissant.com");
  vi.stubEnv("ADMIN_EMAILS", "admin@example.test,second@example.test");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(Response.json({ id: "test-provider-id" }));
  vi.spyOn(ordinaryEmail, "sendEmail");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  expect(ordinaryEmail.sendEmail).not.toHaveBeenCalled();
  expect(forbidden.tracked).not.toHaveBeenCalled();
  expect(forbidden.cloud).not.toHaveBeenCalled();
  // Fixed codes are the complete log contract: no recipient, payload, provider
  // error body, URL, token, key, identifier, or Error object may be recorded.
  for (const args of vi.mocked(console.error).mock.calls) {
    expect(args).toHaveLength(1);
    expect(args[0]).toMatch(/^\[password-reset-email\] (configuration_unavailable|invalid_message|provider_rejected|provider_unconfirmed|send_failed)$/);
  }
  expect(console.warn).not.toHaveBeenCalled();
  expect(console.info).not.toHaveBeenCalled();
  expect(console.log).not.toHaveBeenCalled();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("branded password reset template", () => {
  it.each(["es", "en"] as const)("has one reset action, a short fallback and no visible token/project URL in %s", locale => {
    const resetUrl = link(locale);
    const mail = passwordResetEmail(resetUrl, locale);
    const html = ordinaryEmail.shell(mail.body, mail.preview, locale, mail.footerNote);
    const document = new JSDOM(html).window.document;
    const links = [...document.querySelectorAll("a")];
    expect(mail.subject).toBe(locale === "es" ? "Restablece tu contraseña · Not a Croissant" : "Reset your password · Not a Croissant");
    expect(links).toHaveLength(2);
    expect(links.every(anchor => anchor.getAttribute("href") === resetUrl)).toBe(true);
    expect(links[0].textContent).toBe(locale === "es" ? "Crear nueva contraseña" : "Create new password");
    expect(links[1].textContent!.length).toBeLessThan(45);
    const visible = document.body.textContent!;
    expect(visible).toContain("Not a Croissant");
    for (const hidden of [SECRET, PROJECT, "firebaseapp.com", "oobCode", "https://", RECIPIENT]) expect(visible).not.toContain(hidden);
    expect(visible).toContain(locale === "es" ? "puedes ignorar este correo" : "you can ignore this email");
    expect(visible).toContain(locale === "es" ? "Tu contraseña seguirá siendo la misma" : "Your password will stay the same");
    expect(visible).not.toMatch(/pedido|order|unsubscribe|newsletter|72/iu);
    expect(mail.footerNote).toContain(locale === "es" ? "contraseña" : "password");
    expect(document.querySelector("img")?.getAttribute("src")).toBe(`${SITE}/email-header-${locale}.png`);
    expect(ordinaryEmail.htmlToText(mail.body)).toContain(resetUrl);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("escapes link attributes and preserves an encoded in-app continuation", () => {
    const resetUrl = link("es", '/app/pay?note="<&order=test#payment');
    const mail = passwordResetEmail(resetUrl, "es");
    expect(mail.body).toContain("&amp;oobCode=");
    expect(mail.body).not.toContain('note="<');
    const document = new JSDOM(mail.body).window.document;
    expect(document.querySelectorAll("a")).toHaveLength(2);
    expect(document.querySelectorAll("script,iframe,input")).toHaveLength(0);
    for (const anchor of document.querySelectorAll("a")) expect(anchor.getAttribute("href")).toBe(resetUrl);
    expect(ordinaryEmail.htmlToText(mail.body)).toContain(resetUrl);
  });

  it.each([
    "javascript:alert(1)",
    "https://evil.example/__/auth/action?mode=resetPassword&oobCode=FAKE_RECOVERY_CODE_NEVER_VALID",
    "http://demo-password-email.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=FAKE_RECOVERY_CODE_NEVER_VALID",
    "https://other-project.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=FAKE_RECOVERY_CODE_NEVER_VALID",
  ])("rejects an invalid action URL without including it in an exception", resetUrl => {
    expect(() => passwordResetEmail(resetUrl, "es")).toThrowError(new Error("Invalid password reset link"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects missing, duplicated or wrong-purpose action fields", () => {
    for (const mutate of [
      (url: URL) => url.searchParams.delete("oobCode"),
      (url: URL) => url.searchParams.append("oobCode", "OTHER_FAKE_CODE"),
      (url: URL) => url.searchParams.set("mode", "verifyEmail"),
      (url: URL) => url.searchParams.set("continueUrl", "https://evil.example/login"),
      (url: URL) => url.searchParams.set("lang", "en"),
    ]) {
      const url = new URL(link());
      mutate(url);
      expect(() => passwordResetEmail(url.toString(), "es")).toThrowError("Invalid password reset link");
    }
  });
});

describe("direct private mail dispatch", () => {
  it("uses the existing mailbox with the brand name, direct Resend headers, and no delivery record", async () => {
    const resetUrl = link();
    expect(isPasswordResetMailConfigured()).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await sendPasswordResetMail({ to: RECIPIENT, locale: "es", resetUrl })).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [endpoint, request] = fetchMock.mock.calls[0];
    expect(endpoint).toBe("https://api.resend.com/emails");
    expect(request).toMatchObject({ method: "POST", redirect: "error", cache: "no-store" });
    const headers = new Headers(request!.headers);
    expect(headers.get("Authorization")).toBe(`Bearer ${KEY}`);
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.get("Idempotency-Key")).toMatch(/^password-reset-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    expect(request!.signal).toBeInstanceOf(AbortSignal);
    expect(request!.signal!.aborted).toBe(false);
    const payload = JSON.parse(String(request!.body));
    expect(payload.from).toBe("Not a Croissant <noreply@notacroissant.com>");
    expect(payload.to).toBe(RECIPIENT);
    expect(payload.reply_to).toBe("support@notacroissant.com");
    expect(Object.keys(payload).sort()).toEqual(["from", "html", "reply_to", "subject", "text", "to"]);
    expect(payload.text).toContain(resetUrl);
    expect(payload.text).toContain("contraseña de tu cuenta");
    expect(payload.html).toContain("/email-header-es.png");
    expect(payload.html).not.toContain("List-Unsubscribe");
    expect(payload.text).not.toMatch(/<p>|&amp;/);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("localizes both HTML and plain text in English", async () => {
    const resetUrl = link("en");
    expect(await sendPasswordResetMail({ to: RECIPIENT, locale: "en", resetUrl })).toBe(true);
    const payload = JSON.parse(String(fetchMock.mock.calls[0][1]!.body));
    expect(payload.subject).toBe("Reset your password · Not a Croissant");
    expect(payload.html).toContain("/email-header-en.png");
    expect(payload.text).toContain("Create new password");
    expect(payload.text).toContain("Your password will stay the same");
    expect(payload.text).not.toContain("contraseña");
  });

  it("uses the existing first-admin reply fallback without changing the sender address", async () => {
    vi.stubEnv("RESEND_FROM", "noreply@notacroissant.com");
    vi.stubEnv("RESEND_REPLY_TO", "");
    expect(await sendPasswordResetMail({ to: RECIPIENT, locale: "es", resetUrl: link() })).toBe(true);
    const payload = JSON.parse(String(fetchMock.mock.calls[0][1]!.body));
    expect(payload.from).toBe("Not a Croissant <noreply@notacroissant.com>");
    expect(payload.reply_to).toBe("admin@example.test");
  });

  it("omits optional reply-to when none is configured", async () => {
    vi.stubEnv("RESEND_REPLY_TO", ""); vi.stubEnv("ADMIN_EMAILS", "");
    expect(await sendPasswordResetMail({ to: RECIPIENT, locale: "es", resetUrl: link() })).toBe(true);
    const payload = JSON.parse(String(fetchMock.mock.calls[0][1]!.body));
    expect(payload).not.toHaveProperty("reply_to");
  });

  it.each([
    ["RESEND_API_KEY", ""], ["RESEND_API_KEY", "re_FAKE\nINJECTED"],
    ["RESEND_FROM", ""], ["RESEND_FROM", "Name <>"], ["RESEND_FROM", "not-an-email"],
    ["RESEND_FROM", "one@example.test,two@example.test"],
    ["RESEND_FROM", "Name <noreply@example.test>\r\nBcc: other@example.test"],
    ["RESEND_REPLY_TO", "invalid-reply-address"],
  ])("fails closed without I/O for invalid %s configuration", async (name, value) => {
    vi.stubEnv(name, value);
    expect(isPasswordResetMailConfigured()).toBe(false);
    expect(await sendPasswordResetMail({ to: RECIPIENT, locale: "es", resetUrl: link() })).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith("[password-reset-email] configuration_unavailable");
  });

  it.each(["", "not-an-email", "one@example.test,two@example.test", "one@example.test\r\nBcc: two@example.test"])("rejects an invalid recipient without dispatch", async to => {
    expect(await sendPasswordResetMail({ to, locale: "es", resetUrl: link() })).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not dispatch or expose a rejected link", async () => {
    expect(await sendPasswordResetMail({ to: RECIPIENT, locale: "es", resetUrl: `https://evil.example/?secret=${SECRET}` })).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not parse or log a provider error body containing the token and recipient", async () => {
    const response = Response.json({ message: `${SECRET} ${RECIPIENT} ${KEY}` }, { status: 422 });
    const parse = vi.spyOn(response, "json");
    fetchMock.mockResolvedValueOnce(response);
    expect(await sendPasswordResetMail({ to: RECIPIENT, locale: "es", resetUrl: link() })).toBe(false);
    expect(parse).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([{}, { id: "" }, { error: SECRET }, null])("requires provider acceptance with an email id", async response => {
    fetchMock.mockResolvedValueOnce(Response.json(response));
    expect(await sendPasswordResetMail({ to: RECIPIENT, locale: "es", resetUrl: link() })).toBe(false);
  });

  it("handles malformed provider JSON and thrown errors without leaking their contents", async () => {
    fetchMock.mockResolvedValueOnce(new Response(`${SECRET} ${RECIPIENT} ${KEY}`, { status: 200 }));
    expect(await sendPasswordResetMail({ to: RECIPIENT, locale: "es", resetUrl: link() })).toBe(false);
    fetchMock.mockRejectedValueOnce(new Error(`${SECRET} ${RECIPIENT} ${KEY}`));
    expect(await sendPasswordResetMail({ to: RECIPIENT, locale: "es", resetUrl: link() })).toBe(false);
  });

  it("aborts a stalled send, clears the timer and never retries or logs its secret-bearing error", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementationOnce((_url, request) => new Promise((_resolve, reject) => {
      request!.signal!.addEventListener("abort", () => reject(new Error(`${SECRET} ${RECIPIENT} ${KEY}`)), { once: true });
    }));
    const sending = sendPasswordResetMail({ to: RECIPIENT, locale: "es", resetUrl: link() });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await sending).toBe(false);
    expect(fetchMock.mock.calls[0][1]!.signal!.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
