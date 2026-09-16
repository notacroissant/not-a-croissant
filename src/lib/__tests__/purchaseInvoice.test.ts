import { describe, expect, it } from "vitest";
import { invoiceIdentity, invoiceWarnings, parsePurchaseInvoice, suggestedInvoiceCategory, validatePurchaseInvoice } from "../purchaseInvoice";

const invoiceText = `Supplier: Bakery Supply Co.
Invoice # INV-2032
Invoice Date: 01/10/2026
Due Date: 02/10/2026
Description Qty Unit Price Amount
Bread flour 2 cs $22.00 $44.00
Butter 2 pack $9.50 $19.00
Subtotal $63.00
Sales Tax $5.59
Shipping $7.00
Discount -$2.00
Grand Total $73.59
Payment instructions: send to account 123456789`;

describe("supplier invoice extraction and review", () => {
  it("separates products, charges and dates without treating bank instructions as products", () => {
    const v = parsePurchaseInvoice(invoiceText);
    expect(v).toMatchObject({ supplier: "Bakery Supply Co.", number: "INV-2032", date: "2026-01-10", dueDate: "2026-02-10", currency: "USD", subtotalCents: 6300, taxCents: 559, shippingCents: 700, discountCents: 200, totalCents: 7359 });
    expect(v.items).toEqual([{ description: "Bread flour", quantity: 2, unit: "cs", unitPriceCents: 2200, amountCents: 4400 }, { description: "Butter", quantity: 2, unit: "pack", unitPriceCents: 950, amountCents: 1900 }]);
    expect(invoiceWarnings(v)).toEqual([]); expect(suggestedInvoiceCategory(v)).toBe("ingredients");
  });
  it("reads Spanish labels and amounts on a following line", () => {
    const v = parsePurchaseInvoice("Proveedor: El Molino\nFactura número F-21\nFecha: 2026-01-10\nVencimiento 2026-01-20\n3 kg Harina $10.00 $30.00\nSubtotal\n$30.00\nIVA $0.00\nEnvío $5.00\nImporte total\n$35.00");
    expect(v).toMatchObject({ supplier: "El Molino", number: "F-21", totalCents: 3500, shippingCents: 500, dueDate: "2026-01-20" });
    expect(v.items[0]).toMatchObject({ description: "Harina", quantity: 3, unitPriceCents: 1000, amountCents: 3000 });
  });
  it("handles fractional quantities and thousands without stealing the unit price", () => {
    const v = parsePurchaseInvoice("Vendor: Test Supplier\nInvoice # Q2\nDate January 10, 2026\nButter 2.50 lb $480.00 $1,200.00\nTotal $1,200.00");
    expect(v.items[0]).toMatchObject({ quantity: 2.5, unitPriceCents: 48000, amountCents: 120000 });
    expect(v.date).toBe("2026-01-10"); expect(v.totalCents).toBe(120000);
  });
  it("leaves unreadable values blank and warns instead of guessing", () => {
    const v = parsePurchaseInvoice("Bakery Supply\nInvoice\nDate 02/30/2026\nButter $19.00\nTotal ??");
    expect(v.date).toBe(""); expect(v.number).toBe(""); expect(v.totalCents).toBeNull();
    expect(v.items[0]).toMatchObject({ quantity: null, unitPriceCents: null, amountCents: 1900 });
    expect(invoiceWarnings(v).join(" ")).toContain("cantidad");
  });
  it("warns about missing lines, mismatched totals and quantity errors", () => {
    const v = parsePurchaseInvoice(invoiceText); v.items[0].quantity = 200; v.items[1].amountCents = 1700; v.totalCents = 7000;
    const warnings = invoiceWarnings(v).join(" "); expect(warnings).toContain("cantidades y precios"); expect(warnings).toContain("suma de productos"); expect(warnings).toContain("no coinciden con el total");
  });
  it("normalizes supplier and invoice identifiers for duplicate detection", () => {
    const a = parsePurchaseInvoice(invoiceText), b = { ...a, supplier: "BAKERY SUPPLY CO", number: "inv 2032" };
    expect(invoiceIdentity(a)).toBe(invoiceIdentity(b)); expect(invoiceIdentity({ ...a, number: "" })).toBeNull();
  });
  it("allows missing product detail for a consciously reviewed total", () => {
    expect(validatePurchaseInvoice({ ...parsePurchaseInvoice(invoiceText), items: [] }).totalCents).toBe(7359);
  });
  it.each([
    { currency: "CAD" }, { totalCents: 0 }, { totalCents: 23.1 }, { totalCents: -1 }, { date: "2026-02-30" }, { dueDate: "2025-01-01" },
    { items: [{ description: "Butter", quantity: NaN, unit: "", unitPriceCents: 100, amountCents: 100 }] },
    { items: [{ description: "Butter", quantity: 0, unit: "", unitPriceCents: 100, amountCents: 100 }] },
    { items: [{ description: "", quantity: 1, unit: "", unitPriceCents: 100, amountCents: 100 }] },
  ])("rejects invalid accounting data: %j", patch => { expect(() => validatePurchaseInvoice({ ...parsePurchaseInvoice(invoiceText), ...patch })).toThrow(); });
  it("does not silently convert a detected foreign currency", () => { const v = parsePurchaseInvoice(invoiceText + "\nCurrency CAD"); expect(v.currency).toBe("CAD"); expect(() => validatePurchaseInvoice(v)).toThrow("USD"); });
});
