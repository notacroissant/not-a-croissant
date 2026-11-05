// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { t } from "../i18n";
import type { Order } from "../types";
import { confirmationState } from "../orderState";
import { contactErrors } from "../checkoutContact";
import OrderJourney from "@/components/portal/OrderJourney";
import ZelleOrderStatus from "@/components/portal/ZelleOrderStatus";
import { zelleConfirmationSignature } from "../zelleConfirmation";

const state = vi.hoisted(() => ({ locale: "es" as "es" | "en" }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: state.locale, t: (key: Parameters<typeof t>[1]) => t(state.locale, key) }) }));
let root: Root, host: HTMLDivElement;
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it.each(["es", "en"] as const)("separates coordination from production without changing stored data (%s)", async locale => {
  state.locale = locale;
  const order = { status: 0, fulfillment: "delivery", paymentStatus: "pending" } as Order;
  const original = JSON.stringify(order);
  await act(async () => root.render(<OrderJourney order={order} />));
  expect(host.textContent).toContain(t(locale, "orders.coordinationTitle"));
  expect(host.querySelector(".nac-walk")).toBeNull();
  expect(JSON.stringify(order)).toBe(original);
  await act(async () => root.render(<OrderJourney order={{ ...order, status: 1 }} />));
  expect(host.textContent).not.toContain(t(locale, "orders.coordinationBody"));
  expect(host.textContent).toContain(locale === "en" ? "Preparing your order" : "Preparando tu pedido");
  await act(async () => root.render(<OrderJourney order={{ ...order, fulfillment: "pickup", paymentStatus: "paid" }} />));
  expect(host.textContent).toContain(locale === "en" ? "Order received" : "Pedido recibido");
  expect(host.textContent).not.toMatch(/by hand|a mano/);
});

it("never treats a receipt or a date as payment and gives terminal states precedence", () => {
  const order = { status: 0, fulfillment: "pickup", paymentStatus: "pending", paymentMethod: "zelle", confirmedDate: "2099-09-19", zelleProofUrl: "proof" } as Order;
  expect(confirmationState(order)).toBe("zelleReview");
  expect(confirmationState({ ...order, paymentStatus: "failed" })).toBe("failed");
  expect(confirmationState({ ...order, paymentStatus: "paid" })).toBe("paid");
  expect(confirmationState({ ...order, cancelledAt: 1, paymentStatus: "paid" })).toBe("cancelled");
  expect(confirmationState({ ...order, paymentStatus: "refunded" })).toBe("cancelled");
});

it("keeps the server's contact constraints, including international and formatted phones", () => {
  const value = { name: "QA Buyer", email: "buyer@example.invalid", phone: "abc" };
  expect(contactErrors(value)).toEqual(["phone"]);
  for (const phone of ["+34 612 345 678", "(212) 555-0100"]) expect(contactErrors({ ...value, phone })).toEqual([]);
  expect(contactErrors({ ...value, name: "A", email: "bad" })).toEqual(["name", "email", "phone"]);
  expect(contactErrors({ ...value, phone: "1234567" })).toEqual(["phone"]);
  expect(contactErrors(null)).toEqual(["name", "email", "phone"]);
});

it.each(["es", "en"] as const)("also distinguishes receipt acceptance from verified funds in tracking (%s)", async locale => {
  state.locale = locale;
  const order = { status: 0, items: [], totalCents: 3000, fulfillment: "pickup", paymentMethod: "zelle", checkoutMode: "zelle-link", paymentStatus: "pending", confirmedDate: "2099-09-19", zelleProofUrl: "receipt", zelleProofSha256: "hash", zelleProofAmountCents: 3000, zelleOrderConfirmedAt: 1 } as unknown as Order;
  order.zelleOrderConfirmedSignature = zelleConfirmationSignature(order);
  await act(async () => root.render(<ZelleOrderStatus order={order} />));
  expect(host.textContent).toContain(t(locale, "orders.receiptAccepted"));
  expect(host.textContent).toContain(t(locale, "confirm.receiptAcceptedBody"));
  expect(host.textContent).not.toContain(t(locale, "orders.paidConfirmed"));
  await act(async () => root.render(<ZelleOrderStatus order={{ ...order, zelleOrderConfirmedAt: undefined }} />));
  expect(host.textContent).toContain(t(locale, "confirm.zelleReviewTitle"));
});
