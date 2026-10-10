import { describe, expect, it } from "vitest";
import { invoiceNeedsSync } from "../invoiceSync";

const invoice = { stripeInvoiceId: "in_1", stripeInvoiceStatus: "open", paymentStatus: "pending" as const, cancelledAt: null };
describe("invoice reconciliation candidates", () => {
  it("recovers old open invoices and paid invoice/order disagreements", () => {
    expect(invoiceNeedsSync(invoice)).toBe(true);
    expect(invoiceNeedsSync({ ...invoice, stripeInvoiceStatus: "paid" })).toBe(true);
    expect(invoiceNeedsSync({ ...invoice, paymentStatus: "paid" })).toBe(true);
    expect(invoiceNeedsSync({ ...invoice, stripeInvoiceStatus: undefined })).toBe(true);
  });
  it("recovers paid historical invoices until their payment source is known", () => {
    expect(invoiceNeedsSync({ ...invoice, stripeInvoiceStatus: "paid", paymentStatus: "paid" })).toBe(true);
    expect(invoiceNeedsSync({ ...invoice, stripeInvoiceStatus: "paid", paymentStatus: "paid", stripeInvoicePaymentSource: "unknown" })).toBe(true);
    expect(invoiceNeedsSync({ ...invoice, stripeInvoiceStatus: "paid", paymentStatus: "paid", stripeInvoicePaymentSource: "stripe" })).toBe(false);
    expect(invoiceNeedsSync({ ...invoice, stripeInvoiceStatus: "paid", paymentStatus: "paid", stripeInvoicePaymentSource: "external" })).toBe(false);
  });
  it("does not poll non-invoices or settled terminal invoices", () => {
    expect(invoiceNeedsSync({ ...invoice, stripeInvoiceId: null })).toBe(false);
    expect(invoiceNeedsSync({ ...invoice, cancelledAt: 1 })).toBe(true);
    expect(invoiceNeedsSync({ ...invoice, cancelledAt: 1, stripeInvoiceStatus: "paid" })).toBe(true);
    expect(invoiceNeedsSync({ ...invoice, cancelledAt: 1, stripeInvoiceStatus: "paid", stripeInvoicePaymentSource: "stripe" })).toBe(false);
    expect(invoiceNeedsSync({ ...invoice, paymentStatus: "refunded" })).toBe(true);
    expect(invoiceNeedsSync({ ...invoice, paymentStatus: "refunded", stripeInvoiceStatus: "paid" })).toBe(true);
    expect(invoiceNeedsSync({ ...invoice, paymentStatus: "refunded", stripeInvoiceStatus: "paid", stripeInvoicePaymentSource: "external" })).toBe(false);
    expect(invoiceNeedsSync({ ...invoice, stripeInvoiceStatus: "void" })).toBe(false);
  });
});
