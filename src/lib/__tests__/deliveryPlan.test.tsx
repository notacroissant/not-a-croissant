// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import DeliveryPlan, { DeliveryServiceNotice } from "@/components/DeliveryPlan";
import type { DeliveryAvailabilityProps } from "@/components/DeliveryAvailability";
import type { DiaAgenda } from "@/components/useAgenda";
import { minServiceDate, type DeliverySchedule } from "../serviceSchedule";
import type { DeliveryAvailabilityResult, DeliveryCoverageAddress } from "../deliveryArea";

const flow = vi.hoisted(() => ({
  fulfillment: "delivery" as "pickup" | "delivery", preferredDate: "", quantity: 1,
  now: new Date("2026-12-09T15:00:00.000Z"),
  addressProps: null as DeliveryAvailabilityProps | null,
  setFulfillment: vi.fn(), setPreferredDate: vi.fn(), setTimeSlot: vi.fn(),
  store: { deliveryDays: [0, 6], deliveryExceptions: {} as Record<string, boolean>, deliveryWindowStart: "09:00", deliveryWindowEnd: "12:00",
    deliveryBoroughs: ["Brooklyn", "Manhattan"], deliveryFeeCents: 1000, preordersOpen: true, closedMessage: "", loading: false, error: false },
  agenda: { dias: [] as DiaAgenda[], cargando: false, error: false },
}));
vi.mock("@/context/CartContext", () => ({ useCart: () => ({
  fulfillment: flow.fulfillment, preferredDate: flow.preferredDate, setFulfillment: flow.setFulfillment,
  setPreferredDate: flow.setPreferredDate, setTimeSlot: flow.setTimeSlot,
  lines: [{ productId: "classic", qty: flow.quantity }], catalog: [{ id: "classic", dozenFactor: 1 }],
}) }));
vi.mock("@/components/useStoreConfig", () => ({ useStoreConfig: () => flow.store }));
vi.mock("@/components/useAgenda", async importOriginal => ({
  ...await importOriginal<typeof import("@/components/useAgenda")>(), useAgenda: () => flow.agenda,
}));
vi.mock("@/components/usePickupDateLimit", () => ({ usePickupDateLimit: (fulfillment: string, schedule: Partial<DeliverySchedule>) => ({
  now: flow.now, minDate: minServiceDate(fulfillment, schedule, flow.now),
}) }));
vi.mock("@/components/DeliveryAvailability", () => ({ default: (props: DeliveryAvailabilityProps) => {
  flow.addressProps = props;
  return createElement("div", { "data-address-check": true },
    createElement("span", null, "Address check"), createElement("button", { type: "button", onClick: props.onPickup }, "Choose pickup instead"));
} }));

const address: DeliveryCoverageAddress = { line1: "10 Atlantic Avenue", city: "Brooklyn", state: "NY", zip: "11201", borough: "Brooklyn", lat: 40.69, lng: -73.99 };
const eligible: DeliveryAvailabilityResult = { coverage: "eligible", code: null, address, formattedAddress: null, message: "We deliver here." };
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  flow.fulfillment = "delivery"; flow.preferredDate = ""; flow.quantity = 1; flow.addressProps = null;
  flow.store = { deliveryDays: [0, 6], deliveryExceptions: {}, deliveryWindowStart: "09:00", deliveryWindowEnd: "12:00",
    deliveryBoroughs: ["Brooklyn", "Manhattan"], deliveryFeeCents: 1000, preordersOpen: true, closedMessage: "", loading: false, error: false };
  flow.agenda = { cargando: false, error: false, dias: [
    { fecha: "2026-12-11", estado: "libre", quedan: 8 },
    { fecha: "2026-12-12", estado: "libre", quedan: 2 },
    { fecha: "2026-12-13", estado: "libre", quedan: 8 },
    { fecha: "2026-12-14", estado: "libre", quedan: 8 },
    { fecha: "2026-12-19", estado: "lleno", quedan: 0 },
    { fecha: "2026-12-20", estado: "libre", quedan: 0.5 },
    { fecha: "2026-12-26", estado: "libre", quedan: 8 },
  ] };
  flow.setFulfillment.mockImplementation(value => { flow.fulfillment = value; });
  flow.setPreferredDate.mockImplementation(value => { flow.preferredDate = value; });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
const render = () => act(async () => root.render(createElement(DeliveryPlan, { locale: "en" })));
const dates = () => [...host.querySelectorAll<HTMLButtonElement>(".delivery-date-buttons button")];
const coverAddress = () => act(async () => { flow.addressProps!.onAddressChecked?.(address); flow.addressProps!.onResult?.(eligible); });

it("offers pickup after an outside coverage result, without requiring a contact or checkout", async () => {
  await render(); expect(dates()).toHaveLength(0);
  await act(async () => flow.addressProps!.onResult?.({ coverage: "outside", code: "DELIVERY_OUTSIDE_AREA", address: null, formattedAddress: null, message: "Outside our area." }));
  expect(dates()).toHaveLength(0);
  const pickup = [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Choose pickup instead")!;
  await act(async () => pickup.click()); await render();
  expect(flow.setFulfillment).toHaveBeenCalledWith("pickup");
  expect(host.querySelector("[data-address-check]")).toBeNull();
  expect(dates()[0].textContent).toContain("Fri, Dec 11");
  expect(host.textContent).toContain("East Harlem, Manhattan");
  expect(host.querySelector("input[type=email]")).toBeNull();
});

it("offers only eligible weekend dates with capacity after coverage and saves the chosen day to the cart", async () => {
  await render(); await coverAddress();
  expect(dates()).toHaveLength(3);
  expect(dates().map(button => button.querySelector("strong")?.textContent)).toEqual(["Sat, Dec 12", "Sun, Dec 13", "Sat, Dec 26"]);
  await act(async () => dates()[0].click()); await render();
  expect(flow.setPreferredDate).toHaveBeenCalledWith("2026-12-12");
  expect(flow.setTimeSlot).toHaveBeenCalledWith("morning");
  expect(dates()[0].getAttribute("aria-pressed")).toBe("true");
  const deadline = host.querySelector(".delivery-plan-deadline")?.textContent;
  expect(deadline).toContain("Friday, Dec 11, 9:00 AM");
  expect(deadline).toContain("New York time");
  await act(async () => flow.addressProps!.onAddressEdit?.({ line1: "Changed street", city: "Brooklyn", zip: "11201" }));
  expect(dates()).toHaveLength(0);
});

it("uses cart quantity and live configuration when showing dates and the order deadline", async () => {
  flow.quantity = 3;
  flow.store.deliveryWindowStart = "10:30"; flow.store.deliveryWindowEnd = "14:00";
  await render(); await coverAddress();
  expect(dates().map(button => button.querySelector("strong")?.textContent)).toEqual(["Sun, Dec 13", "Sat, Dec 26"]);
  await act(async () => dates()[0].click()); await render();
  expect(host.querySelector(".delivery-plan-deadline")?.textContent).toContain("Saturday, Dec 12, 10:30 AM");
  expect(dates()[0].textContent).toContain("10:30 AM – 2:00 PM");
});

it("does not offer delivery dates when coverage cannot be verified or public ordering is closed", async () => {
  await render();
  await act(async () => flow.addressProps!.onResult?.({ coverage: "unverified", code: "DELIVERY_AREA_UNVERIFIED", address: null, formattedAddress: null, message: "Try again." }));
  expect(dates()).toHaveLength(0);
  flow.store.preordersOpen = false; flow.store.closedMessage = "Volvemos pronto";
  await render();
  expect(host.querySelector("[data-address-check]")).toBeNull();
  expect(host.textContent).toContain("Volvemos pronto");
  expect(dates()).toHaveLength(0);
});

it("lets the early service notice select delivery and move to the address check", async () => {
  flow.fulfillment = "pickup";
  await act(async () => root.render(createElement(DeliveryServiceNotice, { locale: "en", link: true })));
  const link = host.querySelector<HTMLAnchorElement>("a")!;
  expect(link.getAttribute("href")).toBe("#delivery-availability");
  await act(async () => link.click());
  expect(flow.setFulfillment).toHaveBeenCalledWith("delivery");
  expect(flow.setTimeSlot).toHaveBeenCalledWith("morning");
  expect(host.textContent).toContain("Brooklyn and Manhattan");
  expect(host.textContent).toContain("9:00 AM – 12:00 PM");
});

it("shows more eligible pickup dates beyond the first three and saves a later selection", async () => {
  flow.fulfillment = "pickup";
  flow.agenda.dias.push({ fecha: "2026-12-21", estado: "cerrado", quedan: 8 });
  await render();

  expect(dates().map(button => button.querySelector("strong")?.textContent)).toEqual([
    "Fri, Dec 11", "Sat, Dec 12", "Sun, Dec 13",
  ]);
  const select = host.querySelector<HTMLSelectElement>('select[aria-label="More pickup dates"]')!;
  expect([...select.options].map(option => option.value)).toEqual(["", "2026-12-14", "2026-12-26"]);
  await act(async () => {
    select.value = "2026-12-14";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await render();
  expect(flow.setPreferredDate).toHaveBeenCalledWith("2026-12-14");
  expect(select.value).toBe("2026-12-14");
  expect(host.querySelector(".delivery-plan-deadline")?.textContent).toContain("Sunday, Dec 13, 12:00 AM");

  await act(async () => dates()[0].click());
  await render();
  expect(select.value).toBe("");
  expect(flow.setPreferredDate).toHaveBeenLastCalledWith("2026-12-11");
});
