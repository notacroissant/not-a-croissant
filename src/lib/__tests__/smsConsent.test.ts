import { describe, expect, it } from "vitest";
import { orderSmsConsent } from "../smsConsent";

describe("paused order SMS", () => {
  it.each([undefined, false, true, "true", 1, {}, null])("ignores retired consent input without blocking checkout (%s)", value => {
    expect(orderSmsConsent(value, "2125551234", "en", "/app/order", 123)).toBeNull();
  });
  it("does not apply retired SMS number validation to a logistics phone", () => {
    expect(orderSmsConsent(true, "212-555-1234 ext. 8", "es", "/app/checkout", 123)).toBeNull();
  });
});
