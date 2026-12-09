// @vitest-environment jsdom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import CheckoutPage from "@/app/app/checkout/page";
import { t } from "../i18n";
import { publicStoreConfig } from "../storeConfig";
import type { DeliveryAddress, UserProfile } from "../types";

type Profile = Pick<UserProfile, "uid" | "name" | "phone" | "address">;
const mocks = vi.hoisted(() => ({
  uid: "buyer-a" as string | null, profile: null as Profile | null, maps: false,
  history: vi.fn(), token: vi.fn(async () => "test-buyer-token"), push: vi.fn(), update: vi.fn(async (..._args: unknown[]) => {}),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/app/checkout", useRouter: () => ({ push: mocks.push }) }));
vi.mock("next/dynamic", () => ({ default: () => () => createElement("div", null, "Mock payment") }));
vi.mock("@/context/AuthContext", () => ({ useAuth: () => ({
  user: mocks.uid ? { uid: mocks.uid } : null, profile: mocks.profile,
  isGuest: false, getToken: mocks.token, beginGuest: vi.fn(),
}) }));
vi.mock("@/context/I18nContext", () => ({ useI18n: () => ({ locale: "es", t: (key: Parameters<typeof t>[1], vars?: Record<string, string | number>) => t("es", key, vars) }) }));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({
  lines: [{ productId: "classic", name: "Clásicas", unit: "docena", qty: 1, lineTotalCents: 3000 }],
  totalCents: 3000, hasItems: true, clear: vi.fn(), catalog: [{ id: "classic", dozenFactor: 1 }],
  preferredDate: "2099-09-19", setPreferredDate: vi.fn(), fulfillment: "delivery", setFulfillment: vi.fn(),
  timeSlot: null, setTimeSlot: vi.fn(),
}) }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => ({ ...publicStoreConfig(), preordersOpen: true, deliveryDays: [0, 1, 2, 3, 4, 5, 6], loading: false, error: false }) }));
vi.mock("@/components/useAgenda", () => ({ useAgenda: () => ({ dias: [] }), avisoDeFecha: () => null, primerosLibres: () => [] }));
vi.mock("@/lib/maps", () => ({ mapsEnabled: () => mocks.maps, ensureMaps: async () => null }));
vi.mock("@/lib/firebase/client", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, name: string) => name, doc: (_db: unknown, ...parts: string[]) => parts.join("/"),
  where: (field: string, op: string, value: string) => ({ field, op, value }),
  query: (collection: string, constraint: { value: string }) => ({ collection, uid: constraint.value }),
  getDocs: (...args: unknown[]) => mocks.history(...args), updateDoc: (...args: unknown[]) => mocks.update(...args),
}));
vi.mock("@/components/ui/Animated", () => ({ default: ({ cents }: { cents: number }) => createElement("span", null, cents) }));
vi.mock("@/components/portal/QuickOrderProducts", () => ({ default: () => createElement("div", null, "Products") }));
vi.mock("@/components/portal/useZelleUpload", () => ({ useZelleUpload: () => vi.fn() }));

function address(line1: string, zip = "10001"): DeliveryAddress {
  return { line1, line2: "Old unit", city: "New York", zip, instructions: "Old instructions", lat: 40.7, lng: -74 };
}
function profile(uid = "buyer-a", saved: DeliveryAddress | null = null, phone: string | null = null): Profile {
  return { uid, name: "Buyer", address: saved, phone };
}
function snapshot(...orders: Array<{ address: DeliveryAddress; customerPhone: string; createdAt: number; fulfillment?: string }>) {
  return { forEach: (cb: (doc: { id: string; data: () => unknown }) => void) => orders.forEach((order, i) => cb({
    id: `history-${i}`, data: () => ({ fulfillment: "delivery", ...order }),
  })) };
}
function deferredHistory() {
  let resolve!: (value: ReturnType<typeof snapshot>) => void;
  const promise = new Promise<ReturnType<typeof snapshot>>(done => { resolve = done; });
  return { promise, resolve };
}
function coverageResponse(value: Pick<DeliveryAddress, "line1" | "city" | "zip"> & Partial<Pick<DeliveryAddress, "lat" | "lng">>) {
  return new Response(JSON.stringify({ coverage: "eligible", code: null,
    address: { ...value, state: "NY", borough: value.city === "Brooklyn" ? "Brooklyn" : "Manhattan", lat: value.lat ?? 40.7, lng: value.lng ?? -74 },
    formattedAddress: null, message: "Llegamos a esta dirección. Elige una fecha disponible.",
  }));
}
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  window.history.replaceState(null, "", "/app/checkout");
  mocks.uid = "buyer-a"; mocks.profile = profile(); mocks.maps = false;
  mocks.history.mockReset().mockResolvedValue(snapshot());
  mocks.token.mockClear(); mocks.push.mockClear(); mocks.update.mockClear();
  sessionStorage.clear(); localStorage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("crypto", { randomUUID, subtle: { digest: async (_algorithm: string, data: Uint8Array) => createHash("sha256").update(data).digest() } });
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, options?: RequestInit) => {
    if (url === "/api/delivery/availability") return coverageResponse(JSON.parse(String(options?.body)));
    return new Response(JSON.stringify({ orderId: "test-delivery", orderNum: "TEST-1", totalCents: 3000, requiresPayment: false }));
  }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const render = (strict = false) => act(async () => root.render(strict ? createElement(StrictMode, null, createElement(CheckoutPage)) : createElement(CheckoutPage)));
const input = (key: Parameters<typeof t>[1]) => {
  const fields: Record<string, string> = { "delivery.street": "street", "delivery.city": "city", "delivery.zip": "zip", "delivery.contactPhone": "phone" };
  if (fields[key]) return host.querySelector<HTMLInputElement>(`input[data-checkout-field="${fields[key]}"]`)!;
  if (key === "delivery.unitOpt") return host.querySelector<HTMLInputElement>('input[autoComplete="address-line2"]')!;
  const label = [...host.querySelectorAll("label")].find(item => item.textContent === t("es", key));
  expect(label).toBeDefined();
  return label!.querySelector<HTMLInputElement>("input")!;
};
const checkAddress = () => act(async () => {
  const check = [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Comprobar reparto")!;
  expect(check).toBeDefined(); check.click();
});
async function fill(key: Parameters<typeof t>[1], value: string) {
  const field = input(key);
  expect(field).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("submits the buyer's edited address, not a historical address that arrived while they were typing", async () => {
  const old = deferredHistory(); mocks.history.mockReturnValue(old.promise);
  await render();
  expect(mocks.history).toHaveBeenCalledWith({ collection: "orders", uid: "buyer-a" });
  await fill("delivery.street", "500 New Street");
  await fill("delivery.unitOpt", "Apt 9");
  await fill("delivery.city", "Brooklyn");
  await fill("delivery.zip", "11201");
  await fill("delivery.driverInstructions", "Ring once");
  await fill("delivery.contactPhone", "2125559999");
  await act(async () => old.resolve(snapshot({ address: address("10 Old Street"), customerPhone: "2125550000", createdAt: 20 })));
  expect(input("delivery.street").value).toBe("500 New Street");
  await checkAddress();
  const submit = host.querySelector<HTMLButtonElement>("button.btn-terracotta")!;
  expect(submit.disabled).toBe(false);
  await act(async () => submit.click());
  const sent = JSON.parse(String(vi.mocked(fetch).mock.calls.find(call => call[0] === "/api/orders")?.[1]?.body));
  expect(sent).toMatchObject({ customerPhone: "2125559999", address: {
    line1: "500 New Street", line2: "Apt 9", city: "Brooklyn", zip: "11201", instructions: "Ring once", lat: 40.7, lng: -74,
  } });
});

it.each(["kept", "cleared"] as const)("preserves %s manual fields when the saved profile first resolves", async state => {
  mocks.profile = null;
  await render();
  await fill("delivery.street", "500 New Street");
  await fill("delivery.contactPhone", "2125559999");
  if (state === "cleared") {
    await fill("delivery.street", "");
    await fill("delivery.contactPhone", "");
  }
  mocks.profile = profile("buyer-a", address("10 Saved Street"), "2125550000");
  await render();
  expect(input("delivery.street").value).toBe(state === "cleared" ? "" : "500 New Street");
  expect(input("delivery.contactPhone").value).toBe(state === "cleared" ? "" : "2125559999");
  expect(mocks.history).not.toHaveBeenCalled();
});

it("still fills an untouched form from the saved profile without reading the order history", async () => {
  mocks.profile = null;
  await render();
  mocks.profile = profile("buyer-a", address("10 Saved Street"), "2125550000");
  await render();
  expect(input("delivery.street").value).toBe("10 Saved Street");
  expect(input("delivery.zip").value).toBe("10001");
  expect(input("delivery.contactPhone").value).toBe("2125550000");
  expect(mocks.history).not.toHaveBeenCalled();
});

it.each([false, true])("still fills untouched fields from the newest delivery, including StrictMode=%s", async strict => {
  const old = deferredHistory(); mocks.history.mockReturnValue(old.promise);
  await render(strict);
  await act(async () => old.resolve(snapshot(
    { address: address("50 Latest Delivery"), customerPhone: "2125550050", createdAt: 50 },
    { address: address("10 Old Delivery"), customerPhone: "2125550010", createdAt: 10 },
    { address: address("100 Pickup Address"), customerPhone: "2125550100", createdAt: 100, fulfillment: "pickup" },
  )));
  expect(input("delivery.street").value).toBe("50 Latest Delivery");
  expect(input("delivery.contactPhone").value).toBe("2125550050");
});

it("ignores the previous account's profile/history and preserves what the new buyer types", async () => {
  const old = deferredHistory(); mocks.history.mockReturnValue(old.promise);
  mocks.profile = profile("buyer-a", null, "2125550000");
  await render();
  mocks.uid = "buyer-b";
  // Auth can publish the new user before the new profile snapshot arrives.
  await render();
  expect(input("delivery.contactPhone").value).toBe("");
  await fill("delivery.street", "900 Buyer B Street");
  mocks.profile = profile("buyer-a", address("10 Late A Profile"), "2125550010");
  await render();
  expect(input("delivery.contactPhone").value).toBe("");
  mocks.profile = profile("buyer-b", address("20 B Saved Street"), "2125550020");
  await render();
  await act(async () => old.resolve(snapshot({ address: address("10 A History"), customerPhone: "2125550000", createdAt: 20 })));
  expect(input("delivery.street").value).toBe("900 Buyer B Street");
  expect(input("delivery.contactPhone").value).toBe("2125550020");
});

it("prefills the current account when two history requests finish in reverse order", async () => {
  const a = deferredHistory(), b = deferredHistory();
  mocks.history.mockImplementation(({ uid }: { uid: string }) => uid === "buyer-a" ? a.promise : b.promise);
  await render();
  mocks.uid = "buyer-b"; mocks.profile = profile("buyer-b");
  await render();
  await act(async () => b.resolve(snapshot({ address: address("20 B History"), customerPhone: "2125550020", createdAt: 20 })));
  expect(input("delivery.street").value).toBe("20 B History");
  await act(async () => a.resolve(snapshot({ address: address("10 A History"), customerPhone: "2125550010", createdAt: 10 })));
  expect(input("delivery.street").value).toBe("20 B History");
  expect(input("delivery.contactPhone").value).toBe("2125550020");
});

it("does not apply an account's pending history after sign-out", async () => {
  const old = deferredHistory(); mocks.history.mockReturnValue(old.promise);
  await render();
  mocks.uid = null; mocks.profile = null;
  await render();
  await act(async () => old.resolve(snapshot({ address: address("10 Private History"), customerPhone: "2125550000", createdAt: 20 })));
  expect(input("delivery.street").value).toBe("");
  expect(input("delivery.contactPhone").value).toBe("");
});

it("clears only automatic values while waiting for the next account's own profile", async () => {
  mocks.profile = profile("buyer-a", address("10 A Saved Street"), "2125550010");
  await render();
  expect(input("delivery.street").value).toBe("10 A Saved Street");
  mocks.uid = "buyer-b";
  await render();
  expect(input("delivery.street").value).toBe("");
  expect(input("delivery.contactPhone").value).toBe("");
  mocks.profile = profile("buyer-b", address("20 B Saved Street"), "2125550020");
  await render();
  expect(input("delivery.street").value).toBe("20 B Saved Street");
  expect(input("delivery.contactPhone").value).toBe("2125550020");
});

it("clears an automatically geocoded prefill when changing accounts and signing out", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  mocks.maps = true;
  mocks.profile = profile("buyer-a", { ...address("10 A Saved Street"), lat: null, lng: null }, "2125550010");
  let finish!: (response: Response) => void;
  vi.mocked(fetch).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  await render();
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/api/delivery/availability", expect.any(Object));
  await act(async () => finish(coverageResponse({ line1: "10 A Resolved Street", city: "New York", zip: "10001", lat: 40.8, lng: -73.9 })));
  expect(input("delivery.street").value).toBe("10 A Resolved Street");
  expect(host.textContent).toContain("Llegamos a tu dirección");

  mocks.uid = "buyer-b";
  await render();
  expect(input("delivery.street").value).toBe("");
  expect(input("delivery.contactPhone").value).toBe("");
  mocks.profile = profile("buyer-b", address("20 B Saved Street"), "2125550020");
  await render();
  expect(input("delivery.street").value).toBe("20 B Saved Street");
  mocks.uid = null; mocks.profile = null;
  await render();
  expect(input("delivery.street").value).toBe("");
  expect(input("delivery.contactPhone").value).toBe("");
});

it("preserves manual edits but ignores geocoding from the previous account", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  mocks.maps = true;
  mocks.profile = profile("buyer-a", { ...address("10 A Saved Street"), lat: null, lng: null }, "2125550010");
  await render();
  vi.mocked(fetch).mockClear();
  let finishA!: (response: Response) => void, finishB!: (response: Response) => void;
  vi.mocked(fetch)
    .mockImplementationOnce(() => new Promise(resolve => { finishA = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { finishB = resolve; }));
  await fill("delivery.street", "500 Buyer Street");
  await checkAddress();
  expect(fetch).toHaveBeenCalledTimes(1);
  const oldSignal = vi.mocked(fetch).mock.calls[0][1]?.signal;
  mocks.uid = "buyer-b"; mocks.profile = profile("buyer-b", address("20 B Saved Street"), "2125550020");
  await render();
  expect(input("delivery.street").value).toBe("500 Buyer Street");
  expect(oldSignal?.aborted).toBe(true);
  await act(async () => finishA(coverageResponse({ line1: "500 Stale A Result", city: "New York", zip: "10001", lat: 40.8, lng: -73.9 })));
  expect(input("delivery.street").value).toBe("500 Buyer Street");
  expect(fetch).toHaveBeenCalledTimes(2);
  await act(async () => finishB(coverageResponse({ line1: "500 Current Buyer Street", city: "New York", zip: "10001", lat: 40.9, lng: -73.8 })));
  expect(input("delivery.street").value).toBe("500 Current Buyer Street");
  mocks.uid = null; mocks.profile = null;
  await render();
  expect(input("delivery.street").value).toBe("500 Current Buyer Street");
});
