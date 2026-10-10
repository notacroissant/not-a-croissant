import { describe, expect, it } from "vitest";
import { cardFeeFor, orderStripeFeeCents, stripeFeeFor, totalStripeFeeCents } from "../fees";

describe("stripeFeeFor", () => {
  it("charges 2.9% + 30¢", () => {
    expect(stripeFeeFor(10000)).toBe(320); // $100 → $2.90 + $0.30
    expect(stripeFeeFor(2600)).toBe(105); // one dozen at $26
  });

  it("is zero for non-amounts", () => {
    expect(stripeFeeFor(0)).toBe(0);
    expect(stripeFeeFor(-500)).toBe(0);
    expect(stripeFeeFor(NaN)).toBe(0);
  });
});

describe("orderStripeFeeCents", () => {
  const paidCard = { paymentMethod: "card", paymentStatus: "paid", totalCents: 2600, cancelledAt: null };

  it("estimates the fee for card payments", () => {
    expect(orderStripeFeeCents(paidCard)).toBe(105);
    expect(orderStripeFeeCents({ ...paidCard, paymentMethod: "apple" })).toBe(105);
    expect(orderStripeFeeCents({ ...paidCard, paymentMethod: "google" })).toBe(105);
  });

  it("prefers the real fee Stripe reported", () => {
    expect(orderStripeFeeCents({ ...paidCard, stripeFeeCents: 99 })).toBe(99);
    expect(orderStripeFeeCents({ ...paidCard, stripeFeeCents: 0 })).toBe(0);
  });

  it("uses the verified invoice source for legacy nominal methods", () => {
    const invoice = { ...paidCard, stripeInvoiceId: "in_1", stripeInvoiceStatus: "paid" };
    expect(orderStripeFeeCents({ ...invoice, stripeInvoicePaymentSource: "external", stripeFeeCents: 99 })).toBe(0);
    expect(orderStripeFeeCents({ ...invoice, paymentMethod: "zelle", stripeInvoicePaymentSource: "stripe" })).toBe(105);
    expect(orderStripeFeeCents(invoice)).toBe(0);
  });

  it("charges nothing for offline payments", () => {
    expect(orderStripeFeeCents({ ...paidCard, paymentMethod: "zelle" })).toBe(0);
    expect(orderStripeFeeCents({ ...paidCard, paymentMethod: "cash" })).toBe(0);
    expect(orderStripeFeeCents({ ...paidCard, paymentMethod: "other" })).toBe(0);
  });

  // Desde que se factura por Stripe, un pedido cargado como "efectivo" puede
  // acabar cobrado por Stripe. Esa comisión existe, Stripe nos la dice, y si no
  // se resta el mes se ve mejor de lo que de verdad llegó al banco.
  it("una comisión real manda sobre el método que diga el pedido", () => {
    expect(orderStripeFeeCents({ ...paidCard, paymentMethod: "cash", stripeFeeCents: 176 })).toBe(176);
    expect(orderStripeFeeCents({ ...paidCard, paymentMethod: "zelle", stripeFeeCents: 500 })).toBe(500);
    // Pero sin comisión real no se inventa una: no se sabe si fue tarjeta o
    // transferencia, y cuestan cosas distintas.
    expect(orderStripeFeeCents({ ...paidCard, paymentMethod: "cash" })).toBe(0);
    // Y un pedido cancelado o sin pagar no paga nada, aunque traiga la cifra.
    expect(orderStripeFeeCents({ ...paidCard, paymentMethod: "cash", stripeFeeCents: 176, cancelledAt: 1 })).toBe(0);
  });

  it("charges nothing for unpaid or cancelled orders", () => {
    expect(orderStripeFeeCents({ ...paidCard, paymentStatus: "pending" })).toBe(0);
    expect(orderStripeFeeCents({ ...paidCard, cancelledAt: 1 })).toBe(0);
  });

  it("adds up across orders, skipping the ones that cost nothing", () => {
    expect(
      totalStripeFeeCents([paidCard, { ...paidCard, paymentMethod: "zelle" }, { ...paidCard, stripeFeeCents: 200 }])
    ).toBe(305);
  });
});

describe("cardFeeFor", () => {
  it("is off at 0% and caps at 10%", () => {
    expect(cardFeeFor(10000, 0)).toBe(0);
    expect(cardFeeFor(10000, 3)).toBe(300);
    expect(cardFeeFor(10000, 50)).toBe(1000);
  });
});
