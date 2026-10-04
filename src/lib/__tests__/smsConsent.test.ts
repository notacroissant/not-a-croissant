import { describe, expect, it } from "vitest";
import { orderSmsConsent, smsDisclosure, SMS_CONSENT_VERSION } from "../smsConsent";

describe("order SMS consent", () => {
  it.each([undefined, false])("never infers consent from a phone number (%s)", value => {
    expect(orderSmsConsent(value, "2125551234", "en", "/app/order", 123)).toBeNull();
  });
  it.each(["true", 1, {}, null])("rejects non-boolean consent (%s)", value => {
    expect(() => orderSmsConsent(value, "2125551234", "en", "/app/order", 123)).toThrow();
  });
  it("records server time, phone, language, source and exact versioned wording", () => {
    expect(orderSmsConsent(true, "(212) 555-1234", "en", "/app/order", 123)).toEqual({ optedIn: true, phone: "+12125551234", capturedAt: 123, version: SMS_CONSENT_VERSION, locale: "en", source: "/app/order", disclosure: smsDisclosure.en, purpose: "order-updates" });
  });
  it("supports an explicit international country code", () => {
    expect(orderSmsConsent(true, "+34 612 345 678", "es", "/app/checkout", 123)?.phone).toBe("+34612345678");
  });
  it.each([null, "123", "hello2125551234", "612345678"])("rejects invalid opted-in numbers (%s)", phone => {
    expect(() => orderSmsConsent(true, phone, "es", "/app/order", 123)).toThrow();
  });
});
