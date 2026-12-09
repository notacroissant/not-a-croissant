// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EditarPedido from "@/components/admin/EditarPedido";
import type { Order } from "../types";

const maps = vi.hoisted(() => ({
  enabled: true,
  load: vi.fn(),
  clear: vi.fn(),
  input: null as HTMLInputElement | null,
  changed: null as (() => void) | null,
  place: {} as { address_components?: google.maps.GeocoderAddressComponent[] },
}));
const getToken = vi.hoisted(() => vi.fn(async (): Promise<string | null> => null));
vi.mock("@/lib/maps", () => ({ mapsEnabled: () => maps.enabled, ensureMaps: maps.load }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({ getToken }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({ catalog: [{ id: "classic", nameEs: "Clásicas", unit: "dozen", priceCents: 3000, active: true, dozenFactor: 1 }] }) }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => ({ cardFeePct: 0, deliveryFeeCents: 1000 }) }));
vi.mock("@/components/admin/EmailHistory", () => ({ default: () => null }));
vi.mock("@/components/admin/PaymentDateField", () => ({ default: () => null }));
vi.mock("@/components/admin/ComprobanteZelle", () => ({ default: () => null }));

class AutocompleteStub {
  constructor(input: HTMLInputElement) { maps.input = input; }
  addListener(_event: string, changed: () => void) { maps.changed = changed; }
  getPlace() { return maps.place; }
}

const order: Order = {
  id: "address-edit", orderNum: "TEST-ADDRESS", userId: "customer", customerName: "Cliente de prueba", customerEmail: "",
  paymentStatus: "pending", paymentMethod: "zelle", totalCents: 3000, deliveryFeeCents: 0, cardFeeCents: 0, fulfillment: "pickup", status: 0,
  pickupDate: null, confirmedDate: null, dateConfirmedAt: null, address: null, customerPhone: null, dozens: 1,
  stripePaymentIntentId: null, zelleProofUrl: null, zelleMarkedSentAt: null, adminNote: null, cancelledAt: null, notes: null, createdAt: 1,
  items: [{ productId: "classic", name: "Clásicas", emoji: "", qty: 1, unit: "dozen", unitPriceCents: 3000, lineTotalCents: 3000 }],
};
const save = vi.fn(async (_payload: Record<string, unknown>): Promise<string | null> => null);
const close = vi.fn();
let host: HTMLDivElement, root: Root;

beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  maps.enabled = true; maps.input = null; maps.changed = null; maps.place = {};
  const googleMock = { maps: { places: { Autocomplete: AutocompleteStub }, event: { clearInstanceListeners: maps.clear } } };
  vi.stubGlobal("google", googleMock); maps.load.mockResolvedValue(googleMock); getToken.mockResolvedValue(null);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals();
});

const render = () => act(async () => root.render(createElement(EditarPedido, {
  order, open: true, embedded: true, hideManagement: true, onSave: save, onClose: close,
  onPayment: async () => null, onStatus: async () => null,
})));
const field = (placeholder: string) => host.querySelector<HTMLInputElement>(`[placeholder="${placeholder}"]`)!;
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent === label)!;
const type = (placeholder: string, value: string) => act(async () => {
  const input = field(placeholder);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const selectPlace = (withZip = true) => act(async () => {
  maps.place = { address_components: [
    { long_name: "66-11", short_name: "66-11", types: ["street_number"] },
    { long_name: "Forest Avenue", short_name: "Forest Ave", types: ["route"] },
    { long_name: "Queens", short_name: "Queens", types: ["sublocality_level_1", "political"] },
    { long_name: "New York", short_name: "NY", types: ["administrative_area_level_1"] },
    ...(withZip ? [{ long_name: "11385", short_name: "11385", types: ["postal_code"] }] : []),
  ] };
  maps.changed!();
});

it("searches an address when editing pickup to delivery and saves the selected street, city and ZIP", async () => {
  await render(); expect(maps.load).not.toHaveBeenCalled();
  await act(async () => button("Domicilio").click());
  expect(maps.load).toHaveBeenCalledOnce();
  const street = field("Calle y número *");
  expect(maps.input).toBe(street);
  expect(street.name).toBe("delivery-street-address");
  expect(street.autocomplete).toBe("section-order-delivery shipping address-line1");
  expect(field("ZIP *").autocomplete).toBe("section-order-delivery shipping postal-code");
  await type("Depto / piso (opcional)", "2B");
  await type("Indicaciones (opcional)", "Tocar el timbre");
  await selectPlace();
  expect(street.value).toBe("66-11 Forest Avenue");
  expect(field("Ciudad *").value).toBe("Queens");
  expect(field("ZIP *").value).toBe("11385");
  expect(field("Depto / piso (opcional)").value).toBe("2B");
  expect(field("Indicaciones (opcional)").value).toBe("Tocar el timbre");
  expect(button("Guardar los cambios").disabled).toBe(false);
  await act(async () => button("Guardar los cambios").click());
  expect(save).toHaveBeenCalledWith(expect.objectContaining({
    orderId: "address-edit", fulfillment: "delivery",
    address: { line1: "66-11 Forest Avenue", line2: "2B", city: "Queens", zip: "11385", instructions: "Tocar el timbre" },
  }));
  expect(close).toHaveBeenCalledOnce();
});

it.each(["disabled", "failed"])("allows manual entry when address suggestions are %s", async state => {
  maps.enabled = state !== "disabled";
  if (state === "failed") maps.load.mockRejectedValueOnce(new Error("Maps unavailable"));
  await render(); await act(async () => button("Domicilio").click());
  expect(host.textContent).toContain("Completa calle, ciudad y ZIP.");
  await type("Calle y número *", "66-11 Forest Avenue");
  await type("Ciudad *", "Queens");
  await type("ZIP *", "11385");
  expect(button("Guardar los cambios").disabled).toBe(false);
  await act(async () => button("Guardar los cambios").click());
  expect(save).toHaveBeenCalledWith(expect.objectContaining({
    fulfillment: "delivery", address: expect.objectContaining({ line1: "66-11 Forest Avenue", city: "Queens", zip: "11385" }),
  }));
});

it("does not reuse a previous ZIP when the selected address lacks a postal code", async () => {
  await render(); await act(async () => button("Domicilio").click());
  await type("ZIP *", "10001");
  await selectPlace(false);
  expect(field("ZIP *").value).toBe("");
  await act(async () => button("Guardar los cambios").click());
  expect(save).not.toHaveBeenCalled();
  expect(host.textContent).toContain("Para llevarlo a domicilio hacen falta calle, ciudad y código postal.");
});

it("keeps the entered address available when the optional preview request fails", async () => {
  getToken.mockResolvedValue("test-admin-token");
  const request = vi.fn().mockRejectedValue(new Error("Network unavailable")); vi.stubGlobal("fetch", request);
  await render(); await act(async () => button("Domicilio").click()); await selectPlace();
  await act(async () => { await vi.advanceTimersByTimeAsync(800); });
  expect(request).toHaveBeenCalledOnce();
  expect(field("Calle y número *").value).toBe("66-11 Forest Avenue");
  expect(button("Guardar los cambios").disabled).toBe(false);
  expect(host.textContent).not.toContain("Comprobando con Google");
});

it("does not mark an out-of-area preview as confirmed", async () => {
  getToken.mockResolvedValue("test-admin-token");
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
    comprobada: true, precision: "exacta", formateada: "10 Main Street, NJ", areaIssue: "DELIVERY_OUTSIDE_NY",
  }), { status: 200, headers: { "Content-Type": "application/json" } })));
  await render(); await act(async () => button("Domicilio").click()); await selectPlace();
  await act(async () => { await vi.advanceTimersByTimeAsync(800); });
  expect(host.textContent).toContain("Solo hacemos delivery dentro del estado de Nueva York.");
  expect(host.textContent).not.toContain("Confirmada");
  expect(host.textContent).not.toContain("Puedes guardarlo igual");
});
