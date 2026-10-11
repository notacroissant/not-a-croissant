import { describe, expect, it } from "vitest";
import { orderSmsConsent, normalizeSmsPhone, smsDisclosure, SMS_CONSENT_VERSION } from "../smsConsent";

describe("paused order SMS", () => {
  it.each([undefined, false, true, "true", 1, {}, null])("ignores retired consent input without blocking checkout (%s)", value => {
    expect(orderSmsConsent(value, "2125551234", "en", "/app/order", 123)).toBeNull();
  });
  it("does not apply retired SMS number validation to a logistics phone", () => {
    expect(orderSmsConsent(true, "212-555-1234 ext. 8", "es", "/app/checkout", 123)).toBeNull();
  });
});


describe("restored optional order SMS", () => {
  it("records the exact disclosure, normalized number, source and server timestamp", () => {
    expect(orderSmsConsent(true, "(212) 555-1234", "en", "/app/checkout", 123, SMS_CONSENT_VERSION)).toEqual({ optedIn: true, phone: "+12125551234", capturedAt: 123, version: SMS_CONSENT_VERSION, locale: "en", source: "/app/checkout", disclosure: smsDisclosure.en, purpose: "order-updates" });
  });
  it("allows checkout without opting in even with a logistics-only phone", () => {
    expect(orderSmsConsent(false, "212-555-1234 ext 8", "es", "/app/order", 123, SMS_CONSENT_VERSION)).toBeNull();
  });
  it.each(["212-555-1234 ext 8", "+442071234567", "+2125551234", "123", null])("rejects ambiguous SMS numbers only on affirmative consent: %s", phone => {
    expect(normalizeSmsPhone(phone)).toBeNull();
    expect(() => orderSmsConsent(true, phone, "en", "/app/order", 123, SMS_CONSENT_VERSION)).toThrow();
  });
  it("rejects stale disclosures and forged receipt objects", () => {
    expect(() => orderSmsConsent(true, "2125551234", "en", "/app/order", 123, "old-version")).toThrow();
    expect(() => orderSmsConsent({ optedIn: true }, "2125551234", "en", "/app/order", 123, SMS_CONSENT_VERSION)).toThrow();
  });
});
