import { describe, expect, it } from "vitest";
import { parseUnitPriceCents, unitPriceDecimal, validUnitPriceCents, invoiceLineCents } from "../invoicePrecision";
import { blankInvoice, invoiceWarnings, parsePurchaseInvoice, validatePurchaseInvoice } from "../purchaseInvoice";
import { invoiceMathErrors } from "../invoiceChecks";
import { moneyCents } from "../accounting";
import { parseDocumentInvoice } from "../documentInvoice";

const sample = () => ({ ...blankInvoice(), supplier: "Test supplier", number: "PRECISION-1", date: "2026-09-17", dueDate: "2026-09-18", subtotalCents: 3457, totalCents: 3457, items: [{ description: "Paper", quantity: 1000, unit: "ea", unitPriceCents: 3.4567, amountCents: 3457 }] });

describe("invoice unit-price precision", () => {
  it.each([
    ["0.034567", 3.4567], ["12.456789", 1245.6789], ["1.005", 100.5],
    [".004", 0.4], ["$1,234.567891", 123456.7891], ["0", 0], ["10000000", 1_000_000_000],
  ] as const)("parses %s without rounding to whole cents", (input, cents) => {
    expect(parseUnitPriceCents(input)).toBe(cents);
    expect(validUnitPriceCents(cents)).toBe(true);
    expect(parseUnitPriceCents(unitPriceDecimal(cents))).toBe(cents);
  });
  it.each(["", "1.2345678", "-1", "1e3", "0x10", "1,23.45", "10000000.000001", "NaN", "Infinity"])("rejects invalid price %s", input => {
    expect(parseUnitPriceCents(input)).toBeNull();
  });
  it("rounds only after multiplying, including exact half cents and fractional quantities", () => {
    expect(invoiceLineCents(1000, parseUnitPriceCents("0.034567"))).toBe(3457);
    expect(invoiceLineCents(1000, parseUnitPriceCents("0.004"))).toBe(400);
    expect(invoiceLineCents(1, parseUnitPriceCents("1.005"))).toBe(101);
    expect(invoiceLineCents(2.5, parseUnitPriceCents("4.56789"))).toBe(1142);
    expect(invoiceLineCents(1e-7, parseUnitPriceCents("10000000"))).toBe(100);
    expect(invoiceLineCents(1_000_000, parseUnitPriceCents("0.000001"))).toBe(100);
    expect(invoiceLineCents(null, 1)).toBeNull();
    expect(invoiceLineCents(1, null)).toBeNull();
    expect(invoiceLineCents(0, 1)).toBeNull();
    expect(invoiceLineCents(Infinity, 1)).toBeNull();
  });
  it("preserves prices through server validation and JSON serialization", () => {
    const saved = validatePurchaseInvoice(JSON.parse(JSON.stringify(sample())));
    expect(saved.items[0].unitPriceCents).toBe(3.4567);
    expect(unitPriceDecimal(saved.items[0].unitPriceCents)).toBe("0.034567");
    expect(saved.totalCents).toBe(3457);
    expect(invoiceMathErrors(saved)).toEqual([]);
    expect(invoiceWarnings(saved)).toEqual([]);
  });
  it("keeps ledger money strict and rejects invalid precision on the server", () => {
    expect(moneyCents("34.57")).toBe(3457);
    expect(moneyCents("34.567")).toBeNull();
    expect(() => validatePurchaseInvoice({ ...sample(), totalCents: 3457.1 })).toThrow();
    for (const value of [3.456789, -1, NaN, Infinity, 1_000_000_001]) {
      expect(() => validatePurchaseInvoice({ ...sample(), items: [{ ...sample().items[0], unitPriceCents: value }] })).toThrow(/precio unitario/);
    }
    expect(() => validatePurchaseInvoice({ ...sample(), items: [{ ...sample().items[0], amountCents: 3457.1 }] })).toThrow();
  });
  it("still blocks genuine line and invoice mismatches", () => {
    const wrong = { ...sample(), items: [{ ...sample().items[0], unitPriceCents: 3 }] };
    expect(invoiceMathErrors(wrong).join(" ")).toContain("línea 1");
    expect(invoiceWarnings(wrong).join(" ")).toContain("cantidades y precios");
    expect(invoiceMathErrors({ ...sample(), shippingCents: 500 }).join(" ")).toContain("total");
  });
  it("preserves six-decimal prices from the basic text reader", () => {
    const invoice = parsePurchaseInvoice("Supplier: Test supplier\nInvoice # PRECISION-1\nDate: 09/17/2026\n1000 ea Paper 0.034567 34.57\nSubtotal 34.57\nTotal 34.57");
    expect(invoice.items[0]).toMatchObject({ quantity: 1000, unitPriceCents: 3.4567, amountCents: 3457 });
    expect(invoiceMathErrors(invoice)).toEqual([]);
    expect(validatePurchaseInvoice(invoice).items[0].unitPriceCents).toBe(3.4567);
  });
  it("does not silently round prices above supported precision in the basic reader", () => {
    const invoice = parsePurchaseInvoice("Supplier: Test\nPaper 0.0345678 34.57\nTotal 34.57");
    expect(invoice.items[0].unitPriceCents).toBeNull();
  });
  it.each(["text", "normalized"] as const)("preserves Document AI prices from %s fields", kind => {
    const unitPrice = kind === "text" ? { mentionText: "0.034567" } : { normalizedValue: { moneyValue: { units: "0", nanos: 34_567_000, currencyCode: "USD" } } };
    const { invoice, notes } = parseDocumentInvoice({ entities: [
      { type: "currency", mentionText: "USD", confidence: .99 },
      { type: "line_item", properties: [
        { type: "line_item/description", mentionText: "Paper", confidence: .99 },
        { type: "line_item/quantity", mentionText: "1000", confidence: .99 },
        { type: "line_item/unit_price", confidence: .99, ...unitPrice },
        { type: "line_item/amount", mentionText: "34.57", confidence: .99 },
      ] },
    ] });
    expect(invoice.items[0].unitPriceCents).toBe(3.4567);
    expect(invoiceMathErrors(invoice)).toEqual([]);
    expect(notes).toEqual([]);
  });
  it("leaves unsupported Document AI precision blank rather than silently rounding", () => {
    const { invoice, notes } = parseDocumentInvoice({ entities: [{ type: "line_item", properties: [
      { type: "line_item/description", mentionText: "Paper", confidence: .99 },
      { type: "line_item/unit_price", confidence: .99, normalizedValue: { moneyValue: { units: 0, nanos: 34_567_890 } } },
    ] }] });
    expect(invoice.items[0].unitPriceCents).toBeNull();
    expect(notes.join(" ")).toContain("supera seis decimales");
  });
});
