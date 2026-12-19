import { describe, expect, it } from "vitest";
import type { Order } from "../types";
import { agreement, dueBucket, dueDate, invoiceDeadline, invoiceSnapshot, maturity, movedDueDate, orderDue, stripeDueDate, validTerms } from "../paymentTerms";
import { adminCustomers, termsForContact } from "../adminCustomers";
import { porCobrar } from "../porCobrar";
import { orderReceivable } from "../accounting";
import { productionSignature } from "../kitchen";

const terms = { from: "delivery", days: 15 } as const;
const order = (patch: Partial<Order> = {}) => ({
  id: "a", customerName: "Cafe", customerEmail: "cafe@example.org", userId: "accountA",
  totalCents: 5000, wholesale: true, paymentStatus: "pending", createdAt: 100,
  confirmedDate: "2026-03-01", ...patch
} as Order);

describe("wholesale collection agreements", () => {
  it("counts calendar days across DST, year end and explicit overrides", () => {
    expect(maturity(terms, "2026-12-19", "")).toBe("2027-01-03");
    expect(maturity(terms, "2026-03-01", "")).toBe("2026-03-16");
    expect(maturity({ from: "order", days: 0 }, "", "2028-02-29")).toBe("2028-02-29");
    expect(agreement("2026-02-29", "", "")).toBeNull();
    expect(agreement(terms, "", "2026-10-20")).toBeNull();
    for (const days of [-1, 1.5, 366, "15"]) expect(validTerms({ ...terms, days })).toBe(false);
    expect(stripeDueDate(invoiceDeadline("2026-03-08"))).toBe("2026-03-08");
    expect(new Date(invoiceDeadline("2026-11-01")! * 1000).toISOString()).toBe("2026-11-02T04:59:59.000Z");
  });
  it("only moves delivery-relative dates before issuance and never changes kitchen approval", () => {
    const o = order({ ...agreement(terms, "2026-03-01", "") });
    expect(productionSignature(o)).toEqual(productionSignature(order()));
    expect(movedDueDate(o, "2026-03-03")).toEqual({ paymentDueDate: "2026-03-18" });
    expect(movedDueDate({ ...o, paymentTerms: null }, "2026-03-03")).toEqual({});
    const issued = { ...o, stripeInvoiceId: "in_a", stripeInvoiceDueDate: "2026-03-20" };
    expect(movedDueDate(issued, "2026-03-03")).toEqual({});
    expect(dueDate(issued)).toBe("2026-03-20");
    expect(["19","20","21"].map(d => dueBucket(issued, "2026-03-" + d))).toEqual(["next","today","late"]);
    expect(dueBucket(order(), "2026-03-20")).toBe("none");
  });
  it("requires an unambiguous selected contact", () => {
    const c = { email: "Cafe@example.org", phone: "" };
    const meta = [{ key: "accountA", paymentTerms: terms }];
    expect(termsForContact(c, [order()], meta)).toEqual(terms);
    expect(termsForContact(c, [order(), order({ userId: "accountB" })], meta)).toBeNull();
    expect(termsForContact({ ...c, email: "" }, [order()], meta)).toBeNull();
    expect(termsForContact(c, [order()], [{ ...meta[0], deletedAt: 100 }])).toBeNull();
  });
  it("counts each installment and outstanding difference once across views", () => {
    const invoice = { status: "open", currency: "usd", amount_paid: 1600, amount_remaining: 3400 };
    const o = order({ stripeInvoiceId: "in_a", stripeInvoiceStatus: "open", ...invoiceSnapshot(invoice, 5000) });
    expect(invoiceSnapshot(invoice, 6000).invoicePaidCents).toBeNull();
    expect(invoiceSnapshot({ ...invoice, currency: "eur" }, 5000).invoicePaidCents).toBeNull();
    expect(orderDue({ ...o, stripeInvoiceStatus: "void" })).toBe(5000);
    expect(orderDue({ ...o, paymentStatus: "paid" })).toBe(0);
    const rows = [o, order({ id: "b", paymentStatus: "paid", balanceDueCents: 300, chargedCents: 4700 }),
      order({ cancelledAt: 5 }), order({ paymentStatus: "refunded" }), order({ paymentStatus: "failed" })];
    expect(adminCustomers(rows, {})[0]).toMatchObject({ pending: 2, pendingCents: 3700, paidCents: 6300 });
    expect(rows.reduce((s, row) => s + (orderReceivable(row)?.amountCents ?? 0), 0)).toBe(3700);
    expect(porCobrar(rows).totalCents).toBe(3700);
  });
});
