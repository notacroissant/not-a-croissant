import { afterEach, describe, expect, it, vi } from "vitest";
import { orderSmsText, type OrderSmsEvent } from "../smsText";
import type { Order } from "../types";

const link = `https://www.notacroissant.com/guest#${"a".repeat(43)}`;
const order = (patch: Partial<Order> = {}): Order => ({
  orderNum: "NAC-TEST", createdAt: Date.now(), fulfillment: "pickup", status: 0,
  confirmedDate: "2026-10-16", paymentStatus: "pending", zelleProofUrl: null,
  smsConsent: { locale: "en" }, ...patch,
} as Order);
afterEach(() => vi.unstubAllEnvs());

describe("customer-facing order SMS", () => {
  it.each(["UTC", "America/New_York", "Pacific/Honolulu", "Pacific/Kiritimati"])("keeps the confirmed calendar day in server timezone %s", timezone => {
    vi.stubEnv("TZ", timezone);
    expect(orderSmsText(order(), "date-confirmed", link)).toContain("Friday, October 16, 2026");
    expect(orderSmsText(order({ confirmedDate: "2026-03-08" }), "date-confirmed", link)).toContain("Sunday, March 8, 2026");
    expect(orderSmsText(order({ confirmedDate: "2026-11-01" }), "date-confirmed", link)).toContain("Sunday, November 1, 2026");
  });
  it("uses the consent language and the agreed time slot", () => {
    const sms = orderSmsText(order({ smsConsent: { locale: "es" } as Order["smsConsent"], fulfillment: "delivery", timeSlot: "morning", confirmedTimeSlot: "midday" }), "date-confirmed", link);
    expect(sms).toContain("¡Tenemos fecha! Tu entrega será el viernes, 16 de octubre de 2026.");
    expect(sms).toContain("Franja: Al mediodía.");
    expect(sms).toContain("Responde STOP para darte de baja, HELP para ayuda.");
  });
  it.each([null, "invalid", "2026-02-30"])("does not announce an invalid confirmed date: %s", confirmedDate => {
    expect(orderSmsText(order({ confirmedDate }), "date-confirmed", link)).toBeNull();
  });
  it("does not ask for another payment after payment or receipt submission", () => {
    for (const patch of [{ paymentStatus: "paid" as const }, { zelleProofUrl: "https://example.test/receipt" }]) {
      const sms = orderSmsText(order(patch), "date-confirmed", link);
      expect(sms).toContain("View your order:");
      expect(sms).not.toContain("Details and payment:");
    }
  });
  it.each([
    ["order-created", {}], ["payment-confirmed", { paymentStatus: "paid" }],
    ["date-confirmed", {}], ["receipt-received", { zelleProofUrl: "https://example.test/receipt" }],
    ["payment-reminder", {}], ["status-2", { status: 2 }], ["status-3", { status: 3, fulfillment: "delivery" }],
    ["status-4", { status: 4 }],
  ] as [OrderSmsEvent, Partial<Order>][])("preserves the complete access link on its own line and opt-out instructions for %s", (event, patch) => {
    const sms = orderSmsText(order(patch), event, link)!;
    expect(sms.startsWith("Not a Croissant - NAC-TEST\n\n")).toBe(true);
    expect(sms.split("\n").filter(line => line === link)).toHaveLength(1);
    expect(sms.endsWith("\n\nReply STOP to unsubscribe, HELP for help.")).toBe(true);
  });
  it("distinguishes collected orders from deliveries", () => {
    expect(orderSmsText(order({ status: 4 }), "status-4", link)).toContain("Picked up.");
    expect(orderSmsText(order({ status: 4, fulfillment: "delivery" }), "status-4", link)).toContain("Delivered.");
  });
});
