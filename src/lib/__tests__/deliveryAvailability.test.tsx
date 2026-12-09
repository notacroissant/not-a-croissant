// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import DeliveryAvailability, { type DeliveryAvailabilityProps } from "@/components/DeliveryAvailability";
import { readStoredDeliveryAddress, saveStoredDeliveryAddress } from "../deliveryAddressSession";
import type { DeliveryAvailabilityResult, DeliveryCoverageAddress } from "../deliveryArea";

const maps = vi.hoisted(() => ({ enabled: false, load: vi.fn(), clear: vi.fn(), changed: null as (() => void) | null,
  place: {} as { address_components?: google.maps.GeocoderAddressComponent[] } }));
vi.mock("@/lib/maps", () => ({ mapsEnabled: () => maps.enabled, ensureMaps: maps.load }));
class AutocompleteStub {
  addListener(_event: string, changed: () => void) { maps.changed = changed; }
  getPlace() { return maps.place; }
}

const address: DeliveryCoverageAddress = { line1: "10 Atlantic Avenue", city: "Brooklyn", state: "NY", zip: "11201", borough: "Brooklyn", lat: 40.69, lng: -73.99 };
const eligible: DeliveryAvailabilityResult = { coverage: "eligible", code: null, address, formattedAddress: "10 Atlantic Avenue, Brooklyn, NY 11201", message: "Llegamos a esta dirección. Elige una fecha disponible." };
const outside: DeliveryAvailabilityResult = { coverage: "outside", code: "DELIVERY_OUTSIDE_AREA", address: null, formattedAddress: null, message: "Hacemos delivery en Brooklyn y Manhattan. Puedes elegir pickup." };
const unavailable: DeliveryAvailabilityResult = { coverage: "unverified", code: "DELIVERY_AREA_UNVERIFIED", address: null, formattedAddress: null, message: "No pudimos verificar la cobertura para esta dirección." };
const response = (value: DeliveryAvailabilityResult, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const resultCallback = vi.fn();
const checkedCallback = vi.fn();
const editedCallback = vi.fn();
let host: HTMLDivElement, root: Root;
let request: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  sessionStorage.clear(); maps.enabled = false; maps.changed = null; maps.place = {};
  const googleMock = { maps: { places: { Autocomplete: AutocompleteStub }, event: { clearInstanceListeners: maps.clear } } };
  vi.stubGlobal("google", googleMock); maps.load.mockResolvedValue(googleMock);
  request = vi.fn(async () => response(eligible)); vi.stubGlobal("fetch", request);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount()); host.remove(); sessionStorage.clear(); vi.useRealTimers(); vi.unstubAllGlobals();
});
const render = (props: Partial<DeliveryAvailabilityProps> = {}) => act(async () => root.render(createElement(DeliveryAvailability, {
  locale: "es", onResult: resultCallback, onAddressChecked: checkedCallback, onAddressEdit: editedCallback, ...props,
})));
const field = (name: string) => host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent === label)!;
const type = (name: string, value: string) => act(async () => {
  const input = field(name);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
async function fillAddress() {
  await type("delivery-street-address", "10 Atlantic Ave");
  await type("delivery-city", "Brooklyn");
  await type("delivery-postal-code", "11201");
}

it("checks without an account, shows eligible coverage and preserves the normalized address for checkout", async () => {
  await render({ continueHref: "/app/checkout", config: { deliveryDays: [6], deliveryWindowStart: "10:00", deliveryWindowEnd: "13:00" } });
  expect(host.querySelectorAll("input")).toHaveLength(3);
  expect(field("delivery-street-address").autocomplete).toBe("section-delivery-check shipping address-line1");
  await fillAddress(); expect(request).not.toHaveBeenCalled();
  await act(async () => button("Comprobar reparto").click());
  expect(request).toHaveBeenCalledOnce();
  const [url, options] = request.mock.calls[0];
  expect(url).toBe("/api/delivery/availability");
  expect(JSON.parse(options.body)).toEqual({ line1: "10 Atlantic Ave", city: "Brooklyn", zip: "11201", locale: "es" });
  expect(options.headers).toEqual({ "Content-Type": "application/json" });
  expect(host.textContent).toContain("Llegamos a tu dirección");
  expect(host.textContent).toContain("10:00 a. m. – 1:00 p. m.");
  expect(field("delivery-street-address").value).toBe(address.line1);
  expect(checkedCallback).toHaveBeenCalledWith(address);
  expect(resultCallback).toHaveBeenCalledWith(eligible);
  expect(readStoredDeliveryAddress()).toEqual(address);
  expect(host.querySelector("a")?.getAttribute("href")).toBe("/app/checkout");
});

it("distinguishes an outside address and offers pickup without losing the entered address", async () => {
  request.mockResolvedValueOnce(response(outside));
  const pickup = vi.fn(); await render({ onPickup: pickup }); await fillAddress();
  await act(async () => button("Comprobar reparto").click());
  expect(host.textContent).toContain("Esta dirección está fuera de la zona de reparto");
  expect(resultCallback).toHaveBeenCalledWith(outside);
  expect(checkedCallback).not.toHaveBeenCalled();
  expect(readStoredDeliveryAddress()).toBeNull();
  expect(field("delivery-street-address").value).toBe("10 Atlantic Ave");
  await act(async () => button("Prefiero retirar en East Harlem").click());
  expect(pickup).toHaveBeenCalledOnce();
});

it("keeps an unverified address editable and retries without asking for the same address again", async () => {
  request.mockResolvedValueOnce(response(unavailable, 503));
  await render(); await fillAddress(); await act(async () => button("Comprobar reparto").click());
  expect(host.textContent).toContain("Todavía no pudimos comprobar esta dirección");
  expect(checkedCallback).not.toHaveBeenCalled();
  expect(resultCallback).toHaveBeenLastCalledWith(unavailable);
  expect(field("delivery-postal-code").value).toBe("11201");
  await act(async () => button("Volver a intentar").click());
  expect(request).toHaveBeenCalledTimes(2);
  expect(host.textContent).toContain("Llegamos a tu dirección");
});

it("restores a checked address but asks the server again instead of restoring an eligible verdict", async () => {
  saveStoredDeliveryAddress(address); request.mockResolvedValueOnce(response(outside));
  await render();
  expect(field("delivery-street-address").value).toBe(address.line1);
  expect(field("delivery-postal-code").value).toBe(address.zip);
  expect(request).toHaveBeenCalledOnce();
  expect(resultCallback).toHaveBeenCalledWith(outside);
  expect(checkedCallback).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("Llegamos a tu dirección");
});

it("lets checkout disable automatic restoration and does not check incomplete initial data", async () => {
  saveStoredDeliveryAddress(address);
  await render({ initialAddress: { line1: "", city: "New York", zip: "" }, restoreStoredAddress: false });
  expect(field("delivery-street-address").value).toBe("");
  expect(field("delivery-city").value).toBe("New York");
  expect(request).not.toHaveBeenCalled();
});

it("checks a complete initial address once, ignores parent echoes and preserves subsequent manual edits", async () => {
  await render({ initialAddress: address, restoreStoredAddress: false });
  await render({ initialAddress: { ...address }, restoreStoredAddress: false });
  expect(request).toHaveBeenCalledOnce();
  await type("delivery-street-address", "20 My chosen street");
  expect(host.textContent).not.toContain("Llegamos a tu dirección");
  expect(readStoredDeliveryAddress()).toBeNull();
  await render({ initialAddress: { line1: "30 Late profile street", city: "Manhattan", zip: "10029" }, restoreStoredAddress: false });
  expect(field("delivery-street-address").value).toBe("20 My chosen street");
  expect(request).toHaveBeenCalledOnce();
});

it("rechecks coverage when the live delivery areas change without discarding the address", async () => {
  await render({ initialAddress: address, config: { deliveryBoroughs: ["Brooklyn", "Manhattan"] } });
  expect(host.textContent).toContain("Llegamos a tu dirección");
  request.mockResolvedValueOnce(response(outside));
  await render({ initialAddress: address, config: { deliveryBoroughs: ["Manhattan"] } });
  expect(request).toHaveBeenCalledTimes(2);
  expect(resultCallback).toHaveBeenLastCalledWith(outside);
  expect(host.textContent).not.toContain("Llegamos a tu dirección");
  expect(field("delivery-street-address").value).toBe(address.line1);
});

it("checks a same-number autocomplete choice and clears a prior ZIP when a new choice has none", async () => {
  maps.enabled = true; await render();
  await type("delivery-street-address", "10 Atlantic Ave");
  const parts: google.maps.GeocoderAddressComponent[] = [
    { long_name: "10", short_name: "10", types: ["street_number"] },
    { long_name: "Atlantic Avenue", short_name: "Atlantic Ave", types: ["route"] },
    { long_name: "Brooklyn", short_name: "Brooklyn", types: ["sublocality_level_1"] },
    { long_name: "11201", short_name: "11201", types: ["postal_code"] },
  ];
  maps.place = { address_components: parts };
  await act(async () => maps.changed!());
  expect(request).toHaveBeenCalledOnce();
  expect(field("delivery-city").value).toBe("Brooklyn");
  expect(editedCallback).toHaveBeenCalledWith({ line1: address.line1, city: address.city, zip: address.zip });
  maps.place = { address_components: parts.filter(part => !part.types.includes("postal_code")) };
  await act(async () => maps.changed!());
  expect(field("delivery-postal-code").value).toBe("");
  expect(request).toHaveBeenCalledOnce();
  expect(readStoredDeliveryAddress()).toBeNull();
});

it.each([
  { line1: "209 Joralemon St", city: "Brooklyn", zip: "11201", staleNumber: "20", staleRoute: "South 34th Place", staleCity: "Wyandanch", staleZip: "11798" },
  { line1: "41-17 Main St", city: "Queens", zip: "11355", staleNumber: "209", staleRoute: "Joralemon Street", staleCity: "Brooklyn", staleZip: "11201" },
])("ignores a stale suggestion for another building after manually changing to $line1", async value => {
  maps.enabled = true;
  const firstAddress = { ...address, line1: "20 West 34th Street", city: "New York", zip: "10118", borough: "Manhattan" as const };
  request.mockResolvedValueOnce(response({ ...eligible, address: firstAddress }));
  await render({ initialAddress: { line1: "20 W 34th St", city: "New York", zip: "10001" } });
  expect(field("delivery-street-address").value).toBe(firstAddress.line1);
  await type("delivery-street-address", value.line1);
  await type("delivery-city", value.city);
  await type("delivery-postal-code", value.zip);
  request.mockClear(); checkedCallback.mockClear(); resultCallback.mockClear(); editedCallback.mockClear();
  maps.place = { address_components: [
    { long_name: value.staleNumber, short_name: value.staleNumber, types: ["street_number"] },
    { long_name: value.staleRoute, short_name: value.staleRoute, types: ["route"] },
    { long_name: value.staleCity, short_name: value.staleCity, types: ["locality"] },
    { long_name: value.staleZip, short_name: value.staleZip, types: ["postal_code"] },
  ] };
  await act(async () => {
    // The SDK writes into its attached input before emitting place_changed.
    field("delivery-street-address").value = `${value.staleNumber} ${value.staleRoute}, ${value.staleCity}`;
    maps.changed!();
  });
  expect(field("delivery-street-address").value).toBe(value.line1);
  expect(field("delivery-city").value).toBe(value.city);
  expect(field("delivery-postal-code").value).toBe(value.zip);
  expect(request).not.toHaveBeenCalled();
  expect(editedCallback).not.toHaveBeenCalled();
  expect(checkedCallback).not.toHaveBeenCalled();
  expect(readStoredDeliveryAddress()).toBeNull();
  request.mockResolvedValueOnce(response(unavailable, 503));
  await act(async () => button("Comprobar reparto").click());
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({ line1: value.line1, city: value.city, zip: value.zip, locale: "es" });
});

it("allows a suggestion to complete a house number that is still being typed", async () => {
  maps.enabled = true; await render();
  await type("delivery-street-address", "1");
  maps.place = { address_components: [
    { long_name: "10", short_name: "10", types: ["street_number"] },
    { long_name: "Atlantic Avenue", short_name: "Atlantic Ave", types: ["route"] },
    { long_name: "Brooklyn", short_name: "Brooklyn", types: ["sublocality_level_1"] },
    { long_name: "11201", short_name: "11201", types: ["postal_code"] },
  ] };
  await act(async () => maps.changed!());
  expect(editedCallback).toHaveBeenLastCalledWith({ line1: address.line1, city: address.city, zip: address.zip });
  expect(checkedCallback).toHaveBeenCalledWith(address);
});

it("keeps manual checking usable when the autocomplete SDK fails", async () => {
  maps.enabled = true; maps.load.mockRejectedValueOnce(new Error("SDK unavailable"));
  await render(); await fillAddress(); await act(async () => button("Comprobar reparto").click());
  expect(checkedCallback).toHaveBeenCalledWith(address);
});

it("aborts and ignores an old response after the customer edits and checks a different address", async () => {
  let finishOld!: (value: Response) => void;
  request.mockImplementationOnce(() => new Promise<Response>(resolve => { finishOld = resolve; }));
  await render({ initialAddress: address });
  expect(button("Comprobando dirección…").disabled).toBe(true);
  const oldSignal = request.mock.calls[0][1].signal as AbortSignal;
  await type("delivery-street-address", "66-11 Forest Avenue");
  expect(oldSignal.aborted).toBe(true);
  request.mockResolvedValueOnce(response(outside));
  await act(async () => button("Comprobar reparto").click());
  await act(async () => finishOld(response(eligible)));
  expect(host.textContent).toContain("Esta dirección está fuera de la zona de reparto");
  expect(field("delivery-street-address").value).toBe("66-11 Forest Avenue");
  expect(checkedCallback).not.toHaveBeenCalled();
  expect(resultCallback).toHaveBeenCalledOnce();
  expect(readStoredDeliveryAddress()).toBeNull();
});

it("settles a timed-out check as unverified and never applies a late success", async () => {
  vi.useFakeTimers();
  let finish!: (value: Response) => void;
  request.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
  await render({ initialAddress: address });
  await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
  expect(request.mock.calls[0][1].signal.aborted).toBe(true);
  expect(button("Volver a intentar").disabled).toBe(false);
  expect(resultCallback).toHaveBeenCalledWith(expect.objectContaining({ coverage: "unverified" }));
  await act(async () => finish(response(eligible)));
  expect(checkedCallback).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain("Llegamos a tu dirección");
});

it("does not call the service with an incomplete address and focuses the missing field", async () => {
  await render(); await act(async () => button("Comprobar reparto").click());
  expect(request).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(field("delivery-street-address"));
  expect(field("delivery-street-address").getAttribute("aria-invalid")).toBe("true");
  expect(host.querySelector("[role=alert]")?.textContent).toBe("Escribe la calle y el número.");
});

it("links a checkout server rejection to the affected field without duplicating its alert", async () => {
  await render({ invalidField: "zip", errorDescriptionId: "checkout-address-error" });
  expect(field("delivery-postal-code").getAttribute("data-checkout-field")).toBe("zip");
  expect(field("delivery-postal-code").getAttribute("aria-invalid")).toBe("true");
  expect(field("delivery-postal-code").getAttribute("aria-describedby")).toBe("checkout-address-error");
  expect(field("delivery-street-address").getAttribute("aria-invalid")).toBeNull();
  expect(host.querySelector("[role=alert]")).toBeNull();
});
