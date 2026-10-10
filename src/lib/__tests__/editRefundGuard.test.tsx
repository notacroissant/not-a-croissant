// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EditarPedido from "@/components/admin/EditarPedido";
import type { Order } from "../types";

vi.mock("@/context/CartContext", () => ({ useCart: () => ({ catalog: [{ id: "test-product", nameEs: "Producto de prueba", unit: "unit", priceCents: 1000, active: true, dozenFactor: 1 / 12 }] }) }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => ({ cardFeePct: 0, deliveryFeeCents: 0 }) }));
vi.mock("@/components/admin/EmailHistory", () => ({ default: () => null }));
vi.mock("@/components/admin/PaymentDateField", () => ({ default: () => null }));
vi.mock("@/components/admin/ComprobanteZelle", () => ({ default: () => null }));
const sample: Order = {
  id: "edit-order", orderNum: "TEST-1", userId: "customer", customerName: "Cliente de prueba", customerEmail: "", paymentStatus: "paid", paymentMethod: "card",
  totalCents: 2000, chargedCents: 2000, refundedCents: 0, deliveryFeeCents: 0, cardFeeCents: 0, fulfillment: "pickup", status: 0,
  pickupDate: null, confirmedDate: null, dateConfirmedAt: null, address: null, customerPhone: null, dozens: 2 / 12,
  stripePaymentIntentId: "pi_test", zelleProofUrl: null, zelleMarkedSentAt: null, adminNote: null, cancelledAt: null, notes: null, createdAt: 1,
  items: [{ productId: "test-product", name: "Producto de prueba", emoji: "", qty: 2, unit: "unit", unitPriceCents: 1000, lineTotalCents: 2000 }],
};
const save = vi.fn(async () => null), close = vi.fn();
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = (order: Order) => act(async () => root.render(createElement(EditarPedido, { order, open: true, embedded: true, hideManagement: true, onSave: save, onClose: close, onPayment: async () => null, onStatus: async () => null })));
const saveButton = () => Array.from(host.querySelectorAll<HTMLButtonElement>("button")).find(button => button.textContent === "Guardar los cambios")!;

it("requires the refund action before reducing a paid order, then allows the corrected order", async () => {
  await render(sample);
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Restar Producto de prueba"]')!.click());
  expect(host.textContent).toContain("Primero devuelve $10.00 desde Reembolsar en el pedido.");
  expect(saveButton().disabled).toBe(true);
  await act(async () => saveButton().click());
  expect(save).not.toHaveBeenCalled();
  await render({ ...sample, refundedCents: 1000 });
  expect(host.textContent).toContain("El nuevo total coincide con lo que queda pagado. Guardar no mueve dinero.");
  expect(saveButton().disabled).toBe(false);
  await act(async () => saveButton().click());
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ orderId: "edit-order", items: [{ productId: "test-product", qty: 1 }] }));
  expect(close).toHaveBeenCalledOnce();
});
