import { describe, expect, it } from "vitest";
import { hasCurrentWhatsappConsent, orderNotificationChannel, orderWhatsappConsent, WHATSAPP_CONSENT_VERSION } from "../whatsappConsent";
import { hasCurrentSmsConsent } from "../orderSms";
import { vi } from "vitest";
import type { Order } from "../types";
vi.mock("server-only", () => ({}));
vi.mock("../firebase/admin", () => ({}));
vi.mock("../guest", () => ({}));
describe("WhatsApp consent and exclusive channel", () => {
  it("requires affirmative versioned WhatsApp consent, independently of SMS", () => {
    expect(orderWhatsappConsent(undefined, "+12125550123", "en", "/app/checkout", 1, undefined)).toBeNull();
    expect(orderWhatsappConsent(false, "", "en", "/app/checkout", 1, WHATSAPP_CONSENT_VERSION)).toBeNull();
    expect(() => orderWhatsappConsent(true, "+12125550123", "en", "/app/checkout", 1, "old")).toThrow();
    const c = orderWhatsappConsent(true, "2125550123", "en", "/app/checkout", 1, WHATSAPP_CONSENT_VERSION);
    const o = { customerPhone: "+12125550123", whatsappConsent: c, notificationChannel: "whatsapp" } as Order;
    expect(hasCurrentWhatsappConsent(o)).toBe(true);
    expect(hasCurrentWhatsappConsent({ ...o, customerPhone: "+12125550124" })).toBe(false);
    expect(hasCurrentWhatsappConsent({ ...o, whatsappConsent: null, smsConsent: c })).toBe(false);
    expect(hasCurrentSmsConsent({ ...o, smsConsent: c })).toBe(false);
  });
  it("rejects ambiguous choices and preserves legacy SMS selection", () => {
    expect(orderNotificationChannel(undefined, true, false)).toBe("sms");
    expect(orderNotificationChannel("whatsapp", false, true)).toBe("whatsapp");
    expect(orderNotificationChannel("none", false, false)).toBe("none");
    expect(() => orderNotificationChannel("whatsapp", true, true)).toThrow();
    expect(() => orderNotificationChannel("whatsapp", false, false)).toThrow();
  });
});
