// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { clearStoredDeliveryAddress, readStoredDeliveryAddress, saveStoredDeliveryAddress } from "../deliveryAddressSession";
import type { DeliveryCoverageAddress } from "../deliveryArea";

const address: DeliveryCoverageAddress = { line1: "10 Atlantic Avenue", city: "Brooklyn", state: "NY", zip: "11201", borough: "Brooklyn", lat: 40.69, lng: -73.99 };
afterEach(() => { sessionStorage.clear(); vi.restoreAllMocks(); vi.useRealTimers(); });

it("keeps only the delivery address, without a verdict, apartment or customer identity", () => {
  saveStoredDeliveryAddress({ ...address, name: "Not stored", email: "not-stored@example.test", line2: "Not stored", coverage: "eligible" } as DeliveryCoverageAddress);
  expect(readStoredDeliveryAddress()).toEqual(address);
  const stored = JSON.parse(sessionStorage.getItem(sessionStorage.key(0)!)!);
  expect(Object.keys(stored)).toEqual(["version", "savedAt", "address"]);
  expect(stored.address).toEqual(address);
  clearStoredDeliveryAddress();
  expect(readStoredDeliveryAddress()).toBeNull();
});

it("expires the address after thirty minutes", () => {
  vi.useFakeTimers(); saveStoredDeliveryAddress(address);
  vi.advanceTimersByTime(30 * 60 * 1_000);
  expect(readStoredDeliveryAddress()).toBeNull();
  expect(sessionStorage.length).toBe(0);
});

it("ignores corrupt stored addresses and remains usable without browser storage", () => {
  saveStoredDeliveryAddress(address);
  sessionStorage.setItem(sessionStorage.key(0)!, "not json");
  expect(readStoredDeliveryAddress()).toBeNull();
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("Unavailable"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("Unavailable"); });
  expect(() => saveStoredDeliveryAddress(address)).not.toThrow();
  expect(readStoredDeliveryAddress()).toBeNull();
});
