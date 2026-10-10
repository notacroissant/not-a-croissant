import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";

vi.mock("server-only", () => ({}));
vi.mock("../stripe", () => ({ stripe: {} }));
import { classifyInvoicePayment } from "../stripeInvoice";

const invoice = (over: Record<string, unknown> = {}) => ({ id: "in_one", status: "paid", currency: "usd", amount_due: 3000, amount_paid: 3000, amount_remaining: 0, ...over }) as Stripe.Invoice;
const payment = (over: Record<string, unknown> = {}) => ({ id: "inpay_one", invoice: "in_one", status: "paid", currency: "usd", amount_paid: 3000, payment: { type: "payment_intent", payment_intent: "pi_one" }, ...over }) as Stripe.InvoicePayment;
const all = (data: Stripe.InvoicePayment[], has_more = false) => ({ data, has_more });

describe("actual invoice settlement source", () => {
  it("identifies an allocated successful Stripe payment", () => {
    expect(classifyInvoicePayment(invoice(), all([payment()]))).toEqual({ source: "stripe", paymentIntentId: "pi_one", amountPaidCents: 3000 });
  });

  it("accepts an expanded payment reference", () => {
    expect(classifyInvoicePayment(invoice(), all([payment({ payment: { type: "payment_intent", payment_intent: { id: "pi_one" } } })]))).toMatchObject({ source: "stripe", paymentIntentId: "pi_one" });
  });

  it("uses Basil's complete payment allocation list to identify out-of-band settlement", () => {
    expect(classifyInvoicePayment(invoice(), all([]))).toEqual({ source: "external", paymentIntentId: null, amountPaidCents: 3000 });
  });

  it("also understands explicit out-of-band fields without assuming an absent flag is false", () => {
    expect(classifyInvoicePayment(invoice({ amount_due: undefined, paid_out_of_band: true }), all([]))).toMatchObject({ source: "external" });
    expect(classifyInvoicePayment(invoice({ amount_due: undefined, amount_paid_off_stripe: 3000 }), all([]))).toMatchObject({ source: "external" });
    expect(classifyInvoicePayment(invoice({ paid_out_of_band: false }), all([]))).toMatchObject({ source: "unknown" });
  });

  it("does not select the first of several payment intents", () => {
    const rows = [payment({ amount_paid: 1000 }), payment({ id: "inpay_two", amount_paid: 2000, payment: { type: "payment_intent", payment_intent: "pi_two" } })];
    expect(classifyInvoicePayment(invoice(), all(rows))).toMatchObject({ source: "unknown", reason: expect.stringMatching(/varios cargos/) });
  });

  it.each([
    { paid_out_of_band: true }, { amount_paid_off_stripe: 100 },
  ])("does not silently refund a mixed invoice: %j", fields => {
    expect(classifyInvoicePayment(invoice(fields), all([payment()]))).toMatchObject({ source: "unknown" });
  });

  it("requires manual review when only part of the invoice passed through Stripe", () => {
    expect(classifyInvoicePayment(invoice(), all([payment({ amount_paid: 1000 })]))).toMatchObject({ source: "unknown" });
  });

  it.each([
    { status: "open" }, { currency: "eur" }, { amount_paid: 0 },
    { amount_paid: 3000.5 }, { amount_remaining: 1 },
  ])("rejects an invalid or unsettled invoice: %j", fields => {
    expect(classifyInvoicePayment(invoice(fields), all([payment()]))).toMatchObject({ source: "unknown" });
  });

  it("does not classify a zero-value or balance-paid invoice as a manual cash refund", () => {
    expect(classifyInvoicePayment(invoice({ amount_due: 0 }), all([]))).toMatchObject({ source: "unknown" });
    expect(classifyInvoicePayment(invoice({ amount_due: undefined }), all([]))).toMatchObject({ source: "unknown" });
  });

  it("never treats an incomplete allocation list as offline", () => {
    expect(classifyInvoicePayment(invoice(), all([], true))).toMatchObject({ source: "unknown" });
    expect(classifyInvoicePayment(invoice(), all([payment()], true))).toMatchObject({ source: "unknown" });
  });

  it.each([
    { invoice: "in_other" }, { status: "open" }, { currency: "eur" },
    { amount_paid: null }, { amount_paid: -100 },
    { payment: { type: "charge", charge: "ch_old" } },
    { payment: { type: "payment_intent" } },
  ])("does not guess at inconsistent or unsupported payment records: %j", fields => {
    expect(classifyInvoicePayment(invoice(), all([payment(fields)]))).toMatchObject({ source: "unknown" });
  });
});
