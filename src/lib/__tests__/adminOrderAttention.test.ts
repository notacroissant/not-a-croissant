import { describe, expect, it } from "vitest";
import type { Order } from "../types";
import { adminOrderAttention, adminPaymentSummary, zelleAwaitingCustomer } from "../adminOrderAttention";

const order = (patch: Partial<Order> = {}) => ({
  id: "test", status: 0, paymentStatus: "pending", paymentMethod: "zelle",
  fulfillment: "delivery", totalCents: 3000, confirmedDate: "2026-11-01",
  address: { line1: "10 Test St", city: "New York", zip: "10001" }, ...patch,
} as Order);

describe("the next admin task is independent from payment and delivery labels", () => {
  it("asks for missing address and delivery confirmation before payment", () => {
    expect(adminOrderAttention(order({ address: null, confirmedDate: null })).title).toBe("Completar dirección");
    expect(adminOrderAttention(order({ confirmedDate: null })).title).toBe("Confirmar fecha y franja");
    expect(adminOrderAttention(order({ manualCustomerAddressPending: { line1: "20 Test St", line2: null, city: "New York", zip: "10001", instructions: null } })).title).toBe("Revisar dirección");
  });
  it("separates an unpaid Zelle pickup without proof from a real staff payment task", () => {
    const saved = order({ fulfillment: "pickup", confirmedDate: null, zelleProofUrl: null });
    expect(zelleAwaitingCustomer(saved)).toBe(true);
    expect(adminOrderAttention(saved)).toMatchObject({ kind: "date", title: "Confirmar fecha y franja", tab: "pedido" });
    expect(adminOrderAttention(order({ fulfillment: "pickup", confirmedDate: "2026-11-01", zelleProofUrl: null }))).toMatchObject({ kind: "customer", tab: null });
    expect(adminPaymentSummary(saved)).toEqual({ label: "Zelle · sin comprobante", dueCents: 3000 });
    expect(zelleAwaitingCustomer(order({ fulfillment: "delivery", confirmedDate: null }))).toBe(false);
    expect(zelleAwaitingCustomer(order({ paymentStatus: "paid" }))).toBe(false);
    expect(zelleAwaitingCustomer(order({ zelleProofUrl: "uploaded" }))).toBe(false);
  });
  it("never treats a receipt as a verified bank payment", () => {
    const o = order({ zelleProofUrl: "test-proof" });
    expect(adminOrderAttention(o)).toMatchObject({ kind: "proof", tab: "pago" });
    expect(adminPaymentSummary(o)).toEqual({ label: "Comprobante por revisar", dueCents: 3000 });
  });
  it("keeps completed but unpaid orders actionable and reports failed payments", () => {
    expect(adminOrderAttention(order({ status: 4, confirmedDate: null })).title).toBe("Entregado · falta cobrar");
    expect(adminOrderAttention(order({ paymentStatus: "failed" })).title).toBe("Revisar pago fallido");
  });
  it("shows only the outstanding difference after an edit to a paid order", () => {
    const o = order({ status: 4, paymentStatus: "paid", balanceDueCents: 500 });
    expect(adminOrderAttention(o)).toMatchObject({ kind: "payment", tab: "pago" });
    expect(adminPaymentSummary(o)).toEqual({ label: "Saldo pendiente", dueCents: 500 });
  });
  it("prioritizes unresolved refunds without implying they completed", () => {
    const o = order({ cancelledAt: 123, refundOperation: { status: "review" } as Order["refundOperation"] });
    expect(adminOrderAttention(o).kind).toBe("refund");
  });
  it.each([{ cancelledAt: 123 }, { paymentStatus: "refunded" as const }])("keeps closed orders out of the payment queue: %j", patch => {
    const o = order({ ...patch, balanceDueCents: 500 });
    expect(adminOrderAttention(o).kind).toBe("closed");
    expect(adminPaymentSummary(o).dueCents).toBe(0);
  });
  it("does not ask for payment again while invoice synchronization needs review", () => {
    expect(adminOrderAttention(order({ stripeInvoiceSyncReview: "Review required" }))).toMatchObject({ kind: "invoice", tab: "pago" });
  });
  it.each([
    [0, "Revisar preparación"], [1, "En preparación"], [2, "Coordinar reparto"], [3, "Confirmar entrega"], [4, "Pedido completado"],
  ] as const)("describes paid delivery stage %i accurately", (status, title) => {
    expect(adminOrderAttention(order({ paymentStatus: "paid", status })).title).toBe(title);
  });
});
