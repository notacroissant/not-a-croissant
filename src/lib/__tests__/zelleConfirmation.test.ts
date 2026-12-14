import { describe, expect, it } from "vitest";
import { receiptDateIsCurrent, receiptMatchesOrder, receiptMatchesRecipient, receiptReference, zelleConfirmationSignature, zelleOrderConfirmed } from "../zelleConfirmation";
import { needsAction } from "../orderState";
import { toKitchenOrder } from "../kitchen";
import type { Order } from "../types";

describe("receipt evidence for link orders", () => {
  it("requires the whole order code separately from the transfer reference", () => {
    for (const text of ["Memo: NAC-MEG6UA", "Note nac – meg6ua", "NAC\nMEG6UA"]) expect(receiptMatchesOrder(text, "NAC-MEG6UA")).toBe(true);
    for (const text of ["Confirmation # wvyc4i6sk", "NAC-OTHER1", "NAC-MEG6UA7", "XNAC-MEG6UA", ""]) expect(receiptMatchesOrder(text, "NAC-MEG6UA")).toBe(false);
  });
  it("requires the configured contact or an explicitly labeled full recipient name", () => {
    expect(receiptMatchesRecipient("To\nNOT A CROISSANT", "pay@example.com", "Not a Croissant")).toBe(true);
    expect(receiptMatchesRecipient("To: pay@example.com", "pay@example.com", "Not a Croissant")).toBe(true);
    expect(receiptMatchesRecipient("To +1 (212) 555-1234", "2125551234", "Not a Croissant")).toBe(true);
    expect(receiptMatchesRecipient("NOT A CROISSANT\nTo someone else", "pay@example.com", "Not a Croissant")).toBe(false);
    expect(receiptMatchesRecipient("To notpay@example.com", "pay@example.com", "Not a Croissant")).toBe(false);
    expect(receiptMatchesRecipient("To: other@example.com\nFrom: pay@example.com", "pay@example.com", "Not a Croissant")).toBe(false);
  });
  it("extracts a transaction reference without treating status words as a reference", () => {
    expect(receiptReference("Confirmation number\nR4NY-91234")).toBe("R4NY91234");
    expect(receiptReference("Transaction ID: 98765432")).toBe("98765432");
    expect(receiptReference("Confirmation\nSuccessful")).toBeNull();
  });
  it("accepts current explicit dates and rejects old, future, absent and invalid dates", () => {
    const now = Date.UTC(2026, 9, 3, 17);
    for (const text of ["10/03/2026", "2026-10-03", "Oct 3, 2026"]) expect(receiptDateIsCurrent(text, now, now)).toBe(true);
    for (const text of ["10/01/2025", "11/03/2026", "today", "2026-02-30"]) expect(receiptDateIsCurrent(text, now, now)).toBe(false);
  });
});

it("records receipt verification without authorizing production until bank confirmation or explicit admin release", () => {
  const order = { id: "link", checkoutMode: "zelle-link", paymentMethod: "zelle", paymentStatus: "pending", totalCents: 3000,
    status: 0, fulfillment: "pickup", confirmedDate: "2026-10-04", pickupDate: "2026-10-04", timeSlot: "morning",
    items: [{ productId: "cf", unit: "dozen", qty: 1, name: "Clásicas" }], zelleProofUrl: "https://test/proof", zelleProofSha256: "a".repeat(64),
    zelleProofAmountCents: 3000, zelleProofWarnings: [], zelleOrderConfirmedAt: 1 } as unknown as Order;
  order.zelleOrderConfirmedSignature = zelleConfirmationSignature(order);
  expect(zelleOrderConfirmed(order)).toBe(true);
  expect(needsAction(order)).toBe(false);
  expect(toKitchenOrder(order, {}, { kinds: {}, trayCapacity: 24 }, "", "v", "staff", false)).toMatchObject({ stage: "review", paid: false, approved: false, paymentPending: true });
  expect(toKitchenOrder({ ...order, paymentStatus: "paid" }, {}, { kinds: {}, trayCapacity: 24 }, "", "v", "staff", false)).toMatchObject({ stage: "queued", paid: true });
  for (const patch of [{ totalCents: 4000 }, { confirmedDate: null }, { confirmedTimeSlot: "midday" }, { zelleProofSha256: "b".repeat(64) }, { cancelledAt: 1 }, { paymentStatus: "refunded" }, { zelleProofWarnings: ["duplicate"] }]) {
    expect(zelleOrderConfirmed({ ...order, ...patch } as Order)).toBe(false);
  }
});
