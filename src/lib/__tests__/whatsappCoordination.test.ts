import { describe, expect, it } from "vitest";
import type { Order } from "../types";
import { coordinationMessage, coordinationOrderBlocker } from "../whatsappCoordination";
import { orderWhatsappConsent, WHATSAPP_CONSENT_VERSION } from "../whatsappConsent";
const order = (locale: "en" | "es" = "en") => ({ id: "one", orderNum: "NOT-1042", customerName: "Alex", customerPhone: "+12125550142", locale, fulfillment: "pickup", status: 0, notificationChannel: "whatsapp", whatsappConsent: orderWhatsappConsent(true, "+12125550142", locale, "/app/checkout", 1, WHATSAPP_CONSENT_VERSION) } as Order);
describe("customer-language coordination", () => {
  it.each(["en", "es"] as const)("uses %s from the order even when consent was captured in another language", locale => {
    const o = order(locale); o.whatsappConsent = order(locale === "en" ? "es" : "en").whatsappConsent;
    expect(coordinationMessage(o)).toMatchObject({ locale, variables: { "1": "Alex", "3": "NOT-1042" } });
    expect(coordinationMessage(o).body).toContain(locale === "en" ? "Hi Alex" : "Hola, Alex");
    expect(coordinationOrderBlocker(o)).toBe("");
  });
  it.each([["en", "pickup", "pickup"], ["en", "delivery", "delivery"], ["es", "pickup", "la recogida"], ["es", "delivery", "la entrega"]] as const)("localizes %s %s", (locale, fulfillment, value) => {
    expect(coordinationMessage({ ...order(locale), fulfillment }).variables?.["2"]).toBe(value);
  });
  it("uses captured customer language for legacy orders and refuses to guess when absent", () => {
    const o = order("es"); delete o.locale;
    expect(coordinationMessage(o).locale).toBe("es");
    o.whatsappConsent = null;
    expect(coordinationMessage(o).locale).toBeNull();
    expect(coordinationOrderBlocker(o)).toContain("idioma");
  });
  it("does not reuse consent for a changed phone or another notification channel", () => {
    expect(coordinationOrderBlocker({ ...order(), customerPhone: "+12125550143" })).toContain("no aceptó");
    expect(coordinationOrderBlocker({ ...order(), notificationChannel: "sms" })).toContain("no aceptó");
  });
  it("does not interpolate addresses or multiline template placeholders from customer names", () => {
    const msg = coordinationMessage({ ...order("es"), customerName: "Alex\n{{2}}", address: { line1: "PRIVATE HOME" } as Order["address"] });
    expect(msg.variables?.["1"]).toBe("Alex 2");
    expect(msg.body).not.toContain("{{"); expect(msg.body).not.toContain("PRIVATE HOME");
  });
});
