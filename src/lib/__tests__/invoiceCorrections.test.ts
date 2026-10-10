import { describe, expect, it } from "vitest";
import { canCorrectInvoice, invoiceCorrectionLineMap } from "../invoiceCorrections";
import { blankInvoice, type InvoiceItem } from "../purchaseInvoice";
import type { Bill, LedgerEntry } from "../accounting";

const flour: InvoiceItem = { description: "Bread flour", unit: "bag", packageSize: "50 lb", productCode: "F1", quantity: 2, unitPriceCents: 3000, amountCents: 6000 };
const boxes: InvoiceItem = { description: "Boxes", unit: "case", packageSize: "100 units", productCode: "B1", quantity: 1, unitPriceCents: 2000, amountCents: 2000 };
const invoice = (items: InvoiceItem[]) => ({ ...blankInvoice(), items });

describe("safe invoice correction links", () => {
  it("matches products after row reordering and changed purchase amounts", () => {
    expect([...invoiceCorrectionLineMap(invoice([flour, boxes]), invoice([{ ...boxes, amountCents: 2400 }, { ...flour, quantity: 1, amountCents: 3000 }]))]).toEqual([[0, 1], [1, 0]]);
  });
  it.each(["description", "unit", "packageSize", "productCode", "kind"])("requires re-linking when the product's %s changes", field => {
    expect(invoiceCorrectionLineMap(invoice([flour]), invoice([{ ...flour, [field]: field === "kind" ? "charge" : "different" }])).size).toBe(0);
  });
  it("does not guess among indistinguishable rows or use their old positions", () => {
    expect(invoiceCorrectionLineMap(invoice([flour, { ...flour }]), invoice([flour, { ...flour }])).size).toBe(0);
    expect(invoiceCorrectionLineMap(invoice([flour]), invoice([boxes])).size).toBe(0);
  });
  it("uses a unique preserved source ID to disambiguate otherwise identical products", () => {
    const original = [{ ...flour, sourceId: "one" }, { ...flour, sourceId: "two" }];
    expect([...invoiceCorrectionLineMap(invoice(original), invoice([...original].reverse()))]).toEqual([[0, 1], [1, 0]]);
  });
  it("admits reversed purchases and canceled unpaid bills, never payment copies or active replacements", () => {
    const entry = { invoice: invoice([flour]), receiptUrl: "https://example.test/original", origin: "manual", kind: "expense", reversedBy: "reversal" } as LedgerEntry;
    const bill = { invoice: entry.invoice, receiptUrl: entry.receiptUrl, direction: "payable", cancelledAt: 1, paidCents: 0 } as Bill;
    expect(canCorrectInvoice("entry", entry)).toBe(true);
    expect(canCorrectInvoice("bill", bill)).toBe(true);
    for (const patch of [{ reversedBy: undefined }, { origin: "bill" }, { reversalOf: "old" }, { replacedBy: { sourceType: "bill", sourceId: "new" } }]) expect(canCorrectInvoice("entry", { ...entry, ...patch } as LedgerEntry)).toBe(false);
    expect(canCorrectInvoice("bill", { ...bill, paidCents: 1 })).toBe(false);
    expect(canCorrectInvoice("bill", { ...bill, cancelledAt: null })).toBe(false);
  });
});
