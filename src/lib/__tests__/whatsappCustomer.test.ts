import { describe, expect, it } from "vitest";
import { normalizeWhatsappPhone } from "../whatsappWorkspace";
import { whatsappCustomerSummary, whatsappPhoneLookupValues, type WhatsappCustomerOrder } from "../whatsappCustomer";

describe("WhatsApp customer context", () => {
  it("matches formatted US numbers without confusing international suffixes", () => {
    const variants = whatsappPhoneLookupValues("whatsapp:+12125556789");
    expect(variants).toContain("(212) 555-6789");
    expect(variants).toContain("2125556789");
    expect(variants.every(v => normalizeWhatsappPhone(v) === "+12125556789")).toBe(true);
    expect(whatsappPhoneLookupValues("+342125556789")).not.toContain("2125556789");
    expect(whatsappPhoneLookupValues("@customer123")).toEqual([]);
    expect(whatsappPhoneLookupValues("5556789")).toEqual([]);
  });
  it("counts actual balances without counting canceled or refunded orders as due", () => {
    const base = { totalCents: 3000, status: 0, paymentStatus: "pending" } as WhatsappCustomerOrder;
    expect(whatsappCustomerSummary([base, { ...base, status: 4, paymentStatus: "paid", balanceDueCents: 500 }, { ...base, cancelledAt: 1 }, { ...base, paymentStatus: "refunded" }, { ...base, paymentStatus: "paid", balanceDueCents: -500 }])).toEqual({ count: 5, active: 2, dueCents: 3500 });
  });
});
