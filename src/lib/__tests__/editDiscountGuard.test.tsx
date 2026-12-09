// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EditarPedido from "@/components/admin/EditarPedido";
import type { Order } from "../types";

vi.mock("@/context/CartContext", () => ({
  useCart: () => ({ catalog: [{ id: "test-product", nameEs: "Producto de prueba", unit: "unit", priceCents: 3000, active: true, dozenFactor: 1 / 12 }] }),
}));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => ({ cardFeePct: 0, deliveryFeeCents: 1000 }) }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ getToken: async () => null }) }));
vi.mock("@/lib/maps", () => ({ mapsEnabled: () => false, ensureMaps: async () => null }));
vi.mock("@/components/admin/EmailHistory", () => ({ default: () => null }));
vi.mock("@/components/admin/PaymentDateField", () => ({ default: () => null }));
vi.mock("@/components/admin/ComprobanteZelle", () => ({ default: () => null }));

const sample: Order = {
  id: "edit-discount-order", orderNum: "TEST-DISCOUNT", userId: "customer", customerName: "Cliente de prueba", customerEmail: "",
  paymentStatus: "pending", paymentMethod: "zelle", totalCents: 2700, discountCents: 300, discountReason: null, couponCode: "ARGNY10",
  refundedCents: 0, deliveryFeeCents: 0, cardFeeCents: 0, fulfillment: "pickup", status: 0,
  pickupDate: null, confirmedDate: null, dateConfirmedAt: null, address: null, customerPhone: null, dozens: 1 / 12,
  stripePaymentIntentId: null, zelleProofUrl: null, zelleMarkedSentAt: null, adminNote: null, cancelledAt: null, notes: null, createdAt: 1,
  items: [{ productId: "test-product", name: "Producto de prueba", emoji: "", qty: 1, unit: "unit", unitPriceCents: 3000, lineTotalCents: 3000 }],
};
const save = vi.fn(async (_payload: Record<string, unknown>): Promise<string | null> => null);
const close = vi.fn();
let host: HTMLDivElement, root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = (order: Order) => act(async () => root.render(createElement(EditarPedido, {
  order, open: true, embedded: true, hideManagement: true,
  onSave: save, onClose: close, onPayment: async () => null, onStatus: async () => null,
})));
const button = (label: string) => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(item => item.textContent === label)!;
const input = (selector: string) => host.querySelector<HTMLInputElement>(selector)!;
async function fill(selector: string, value: string) {
  await act(async () => {
    const field = input(selector);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it.each(["paid", "pending"] as const)("permite añadir el envío conservando el descuento anterior sin motivo (%s)", async paymentStatus => {
  await render({ ...sample, paymentStatus });
  await act(async () => button("Domicilio").click());
  await fill('[placeholder="Calle y número *"]', "10 Test St");
  await fill('[placeholder="ZIP *"]', "11385");

  expect(input('[aria-label="Descuento en dólares"]').value).toBe("3.00");
  expect(input('[aria-label="Motivo del descuento"]').value).toBe("");
  expect(input('[aria-label="Motivo del descuento"]').getAttribute("aria-invalid")).not.toBe("true");
  expect(host.textContent).toContain("$37.00");
  expect(host.textContent).toContain(paymentStatus === "paid"
    ? "Quedan $10.00 pendientes. Puedes guardar y cobrarlos después."
    : "Sin pagar todavía: pagará $37.00");
  expect(button("Guardar los cambios").disabled).toBe(false);

  await act(async () => button("Guardar los cambios").click());
  expect(save).toHaveBeenCalledOnce();
  expect(save).toHaveBeenCalledWith(expect.objectContaining({
    orderId: sample.id,
    fulfillment: "delivery",
    address: expect.objectContaining({ line1: "10 Test St", city: "New York", zip: "11385" }),
    discount: { mode: "fixed", value: 300, reason: "" },
  }));
  expect(save.mock.calls[0][0]).not.toHaveProperty("paymentStatus");
  expect(close).toHaveBeenCalledOnce();
});

it.each([0, 300])("explica por qué falta el motivo de un descuento nuevo o modificado (antes: %i)", async discountCents => {
  await render({ ...sample, totalCents: 3000 - discountCents, discountCents });
  await fill('[aria-label="Descuento en dólares"]', "5.00");

  const reason = input('[aria-label="Motivo del descuento"]');
  expect(reason.getAttribute("aria-invalid")).toBe("true");
  const helpId = reason.getAttribute("aria-describedby");
  expect(helpId).toBeTruthy();
  const explanation = document.getElementById(helpId!);
  expect(explanation?.getAttribute("role")).toBe("alert");
  expect(explanation?.textContent).toMatch(/motivo.*guardar/i);
  expect(button("Guardar los cambios").disabled).toBe(true);
  await act(async () => button("Guardar los cambios").click());
  expect(save).not.toHaveBeenCalled();

  await fill('[aria-label="Motivo del descuento"]', "Compensación por demora");
  expect(reason.getAttribute("aria-invalid")).not.toBe("true");
  expect(button("Guardar los cambios").disabled).toBe(false);
  await act(async () => button("Guardar los cambios").click());
  expect(save).toHaveBeenCalledWith(expect.objectContaining({
    discount: { mode: "fixed", value: 500, reason: "Compensación por demora" },
  }));
});
