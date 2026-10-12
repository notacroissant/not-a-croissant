import { describe, it, expect } from "vitest";
import { replyWindowOpen, WHATSAPP_WINDOW_MS, whatsappAddress, safePushEndpoint, notificationPath, canAdvanceWhatsappStatus } from "../communicationPolicy";
describe("WhatsApp reply and callback boundaries", () => {
  it("expires exactly at 24 hours, rejects future timestamps", () => {
    const now = Date.now();
    expect(replyWindowOpen(now - WHATSAPP_WINDOW_MS + 1, now)).toBe(true);
    expect(replyWindowOpen(now - WHATSAPP_WINDOW_MS, now)).toBe(false);
    expect(replyWindowOpen(now + 1, now)).toBe(false);
    expect(replyWindowOpen(NaN, now)).toBe(false);
  });
  it("requires a real international WhatsApp address", () => {
    expect(whatsappAddress("+12125551234")).toBe("whatsapp:+12125551234");
    for (const value of ["2125551234", "whatsapp:+0123", "sms:+12125551234", "whatsapp://a", "../users"]) expect(whatsappAddress(value)).toBeNull();
  });
  it("retains terminal delivery states when callbacks arrive late", () => {
    expect(canAdvanceWhatsappStatus("delivered", "sent")).toBe(false);
    expect(canAdvanceWhatsappStatus("delivered", "read")).toBe(true);
    expect(canAdvanceWhatsappStatus("read", "failed")).toBe(false);
    expect(canAdvanceWhatsappStatus("failed", "queued")).toBe(false);
    expect(canAdvanceWhatsappStatus("unknown", "delivered")).toBe(true);
    expect(canAdvanceWhatsappStatus("sent", "__proto__")).toBe(false);
  });
});
describe("push destinations", () => {
  it("allows the actual push providers and rejects arbitrary network requests", () => {
    for (const value of ["https://web.push.apple.com/Qabc", "https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/abc"]) expect(safePushEndpoint(value)).toBe(value);
    for (const value of ["http://fcm.googleapis.com/abc", "https://localhost/abc", "https://169.254.169.254/", "https://fcm.googleapis.com.evil.test/a", "https://a@web.push.apple.com/a", "https://web.push.apple.com:444/a", "https://web.push.apple.com/a#b"]) expect(safePushEndpoint(value)).toBeNull();
  });
  it("only opens the NOT admin panel", () => {
    expect(notificationPath("/app/admin?s=whatsapp&thread=abc")).toBe("/app/admin?s=whatsapp&thread=abc");
    for (const value of ["//evil.test", "https://evil.test", "/app/administrator", "/app/admin\\evil", "/app/admin\n"]) expect(notificationPath(value)).toBe("/app/admin");
  });
});
