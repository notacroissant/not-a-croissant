import { describe, expect, it } from "vitest";
import { parseDocumentInvoice, type InvoiceDocument } from "../documentInvoice";
import { invoiceMathErrors } from "../invoiceChecks";
const text = (type: string, mentionText: string, confidence = .99) => ({ type, mentionText, confidence });
const money = (type: string, units: number) => ({ type, confidence: .99, normalizedValue: { moneyValue: { currencyCode: "USD", units } } });
const sample = (): InvoiceDocument => ({ entities: [
  text("supplier_name", "Example Mills"), text("invoice_id", "TEST-1"),
  { type: "invoice_date", confidence: .99, normalizedValue: { dateValue: { year: 2026, month: 6, day: 18 } } },
  money("total_amount", 29), money("net_amount", 29),
  { type: "line_item", properties: [text("line_item/description", "BREAD FLOUR 50 LB"), text("line_item/unit", "bag"), text("line_item/quantity", "1"), money("line_item/unit_price", 23), money("line_item/amount", 23)] },
  { type: "line_item", properties: [text("line_item/description", "Fuel surcharge"), money("line_item/amount", 6)] },
] });
describe("specialized invoice fields and arithmetic", () => {
  it("keeps package weight separate from purchased units and includes a surcharge once", () => {
    const { invoice, notes } = parseDocumentInvoice(sample());
    expect(invoice.items[0]).toMatchObject({ quantity: 1, packageSize: "50 LB", unitPriceCents: 2300, amountCents: 2300, kind: "product" });
    expect(invoice.items[1]).toMatchObject({ kind: "charge", quantity: null, amountCents: 600 });
    expect(invoice).toMatchObject({ currency: "USD", totalCents: 2900, date: "2026-06-18" });
    expect(notes).toEqual([]); expect(invoiceMathErrors(invoice)).toEqual([]);
  });
  it("flags uncertain and duplicated fields and does not guess ambiguous dates or currency", () => {
    const { invoice, notes } = parseDocumentInvoice({ entities: [text("supplier_name", "A", .2), text("supplier_name", "B"), text("invoice_date", "06/07/26")] });
    expect(invoice.date).toBe(""); expect(invoice.currency).toBe("???");
    expect(notes.join(" ")).toMatch(/varios valores/); expect(notes.join(" ")).toMatch(/dudosa/);
  });
  it("blocks wrong quantities, incomplete totals and double-counted delivery", () => {
    const { invoice } = parseDocumentInvoice(sample());
    expect(invoiceMathErrors({ ...invoice, items: invoice.items.map((i, n) => n ? i : { ...i, quantity: 50 }) }).join(" ")).toContain("línea 1");
    expect(invoiceMathErrors({ ...invoice, shippingCents: 600 }).join(" ")).toContain("total");
    expect(invoiceMathErrors({ ...invoice, subtotalCents: 2300 }).join(" ")).toContain("subtotal");
  });
  it("rejects malformed responses and leaves missing money blank", () => {
    expect(() => parseDocumentInvoice({})).toThrow();
    expect(parseDocumentInvoice({ entities: [] }).invoice.totalCents).toBeNull();
    expect(parseDocumentInvoice({ entities: [{ type: "total_amount", normalizedValue: { moneyValue: { units: "NaN" } } }] }).invoice.totalCents).toBeNull();
  });
});
