import { describe, expect, it } from "vitest";
import { agentDisplayName, inboxOrderHref, matchingWhatsappOrders, normalizeWhatsappPhone, signedWhatsappBody, whatsappOrderSummary } from "../whatsappWorkspace";
import type { Order } from "../types";
const order = { id: "order-1", orderNum: "NAC-1", customerPhone: "(914) 454-7959", customerName: "Test", items: [{ qty: 1, name: "Docena" }], totalCents: 3000, confirmedDate: null, pickupDate: "2026-10-16", paymentStatus: "pending" } as Order;
describe("WhatsApp order context", () => {
  it("matches formatted US phones and explicit international numbers without suffix matches", () => {
    expect(normalizeWhatsappPhone("(914) 454-7959")).toBe("+19144547959");
    expect(normalizeWhatsappPhone("0034 612 345 678")).toBe("+34612345678");
    expect(normalizeWhatsappPhone("+34 612 345 678")).toBe("+34612345678");
    expect(normalizeWhatsappPhone("612345678")).toBeNull();
    expect(normalizeWhatsappPhone("9144547959 ext 5")).toBeNull();
    expect(matchingWhatsappOrders([order], "+19144547959")).toEqual([order]);
    expect(matchingWhatsappOrders([order], "+349144547959")).toEqual([]);
  });
  it("carries the order and exact phone into the inbox without sending anything", () => {
    const url = new URL(inboxOrderHref(order), "https://www.notacroissant.com");
    expect(url.searchParams.get("order")).toBe(order.id);
    expect(url.searchParams.get("phone")).toBe("+19144547959");
  });
  it("does not present requested dates or payment evidence as confirmed", () => {
    const es = whatsappOrderSummary(order, "es");
    expect(es).toContain("Fecha pendiente de confirmar");
    expect(es).not.toContain("16");
    expect(es).toContain("Pago: pendiente de confirmar");
    expect(whatsappOrderSummary({ ...order, confirmedDate: "2026-10-16", paymentStatus: "paid" }, "en")).toContain("Confirmed date: October 16, 2026");
  });
  it("shows the agent without exposing an email in customer signatures", () => {
    expect(agentDisplayName("staff@example.com")).toBe("Equipo NOT");
    expect(signedWhatsappBody("Hola", "Will", true)).toBe("Hola\n\n— Will · NOT");
    expect(signedWhatsappBody("Hola", "Will", false)).toBe("Hola");
  });
});
