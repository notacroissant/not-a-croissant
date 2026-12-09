import { beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_BY_ID } from "../catalog";
import { checkoutAddressCopy, checkoutAddressIssue } from "../checkoutGuidance";
import { deliveryAreaMessage } from "../deliveryArea";
import { customerErrorMessage } from "../i18n/customerError";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ db: vi.fn(), geocode: vi.fn(), reserve: vi.fn(), notify: vi.fn(), email: vi.fn(), charge: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: mocks.db, verifyBearer: async () => ({ uid: "test-shopper" }) }));
vi.mock("@/lib/botProtection", () => ({ checkShopper: async () => null }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "offline", rateLimit: async () => ({ ok: true }), tooManyRequests: vi.fn() }));
vi.mock("@/lib/firebase/catalogServer", () => ({ getCatalogById: async () => CATALOG_BY_ID }));
vi.mock("@/lib/direccionServer", () => ({ comprobarDireccion: mocks.geocode, textoDeDireccion: (a: object) => JSON.stringify(a) }));
vi.mock("@/lib/notifyError", () => ({ notifyError: mocks.notify }));
vi.mock("@/lib/orderReservation", async original => ({ ...await original<typeof import("../orderReservation")>(), saveReservedOrder: mocks.reserve }));
vi.mock("@/lib/email", () => ({ sendEmail: mocks.email }));
vi.mock("@/lib/stripe", () => ({ stripe: { paymentIntents: { create: mocks.charge } } }));

import { POST } from "@/app/api/orders/route";

const resolved = (city = "New York", state = "NY", zip = "10029", county = "New York County") => ({
  precision: "exacta", state, city, zip, county, line1: "123 Test St", lat: 40.79, lng: -73.94,
});
function submit(extra: Record<string, unknown> = {}) {
  return POST(new Request("https://example.test/api/orders", { method: "POST", body: JSON.stringify({
    items: [{ productId: "cf", qty: 1 }], fulfillment: "delivery", pickupDate: "2099-09-19",
    paymentMethod: "card", customerPhone: "2125551234",
    address: { line1: "123 Test St", city: "Charlotte", zip: "28202", state: "NY", lat: 40.79, lng: -73.94 }, ...extra,
  }) }));
}
beforeEach(() => {
  vi.clearAllMocks();
  // Deliberately stop authorized coverage at the next independent gate.
  mocks.db.mockReturnValue({ doc: () => ({ get: async () => ({ data: () => ({ preordersOpen: false }) }) }) });
  mocks.geocode.mockResolvedValue(resolved("Charlotte", "NC", "28202"));
});
function noEffects() {
  expect(mocks.reserve).not.toHaveBeenCalled(); expect(mocks.email).not.toHaveBeenCalled();
  expect(mocks.charge).not.toHaveBeenCalled(); expect(mocks.notify).not.toHaveBeenCalled();
}

describe("server-enforced configured borough delivery", () => {
  it.each([undefined, "zelle-link"])("rejects Charlotte before any order/payment for %s checkout, ignoring a claimed NY state/map pin", async checkoutMode => {
    const response = await submit({ checkoutMode });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body).toMatchObject({ code: "DELIVERY_OUTSIDE_NY" });
    expect(checkoutAddressIssue(body)).toBe("outside-area");
    noEffects();
  });
  it.each(["NC", "NJ", "CT", "MA", "CA"])("rejects state %s even with an NY-looking ZIP and city", async state => {
    mocks.geocode.mockResolvedValue(resolved("New York", state, "10001"));
    expect((await submit()).status).toBe(400); noEffects();
  });
  it.each([["New York", "10029", "New York County"], ["Brooklyn", "11211", "Kings County"]])("allows %s, %s through the coverage gate", async (city, zip, county) => {
    mocks.geocode.mockResolvedValue(resolved(city, "NY", zip, county));
    const response = await submit({ address: { line1: "123 Test St", city, zip } });
    expect(response.status).toBe(409); expect(await response.json()).toMatchObject({ closed: true }); noEffects();
  });
  it.each(["Queens County", "Bronx County", "Richmond County", "Albany County", "Erie County", "Suffolk County"])("rejects %s despite a claimed city, ZIP and admin override", async county => {
    mocks.geocode.mockResolvedValue(resolved("New York", "NY", "10001", county));
    const response = await submit({ deliveryAreaException: true });
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body).toMatchObject({ code: "DELIVERY_OUTSIDE_AREA" });
    expect(checkoutAddressIssue(body)).toBe("outside-area"); noEffects();
  });
  it("honors a configured additional borough", async () => {
    mocks.db.mockReturnValue({ doc: () => ({ get: async () => ({ data: () => ({ preordersOpen: false, deliveryBoroughs: ["Queens"] }) }) }) });
    mocks.geocode.mockResolvedValue(resolved("Queens", "NY", "11385", "Queens County"));
    const response = await submit();
    expect(response.status).toBe(409); expect(await response.json()).toMatchObject({ closed: true }); noEffects();
  });
  it.each([null, { precision: "exacta", state: "" }, { precision: "exacta" }])("fails closed when state cannot be verified: %j", async result => {
    mocks.geocode.mockResolvedValue(result);
    const response = await submit(); expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "DELIVERY_AREA_UNVERIFIED" });
    noEffects();
  });
  it("keeps the existing exact-address rejection and permits pickup without an address check", async () => {
    mocks.geocode.mockResolvedValue({ precision: "no-encontrada", state: "", problema: "Google no encuentra esa dirección" });
    expect((await submit()).status).toBe(400);
    mocks.geocode.mockClear();
    const response = await submit({ fulfillment: "pickup", address: null });
    expect(response.status).toBe(409); expect(mocks.geocode).not.toHaveBeenCalled(); noEffects();
  });
  it("shows the coverage restriction and service failure in both languages", () => {
    expect(checkoutAddressCopy("outside-area", "en").message).toContain("Brooklyn and Manhattan");
    expect(checkoutAddressCopy("outside-area", "es").message).toContain("Brooklyn y Manhattan");
    expect(checkoutAddressCopy("outside-area", "en", { deliveryBoroughs: ["Queens"] }).message).toContain("Queens");
    expect(customerErrorMessage(deliveryAreaMessage("DELIVERY_AREA_UNVERIFIED"), "en", "wrong fallback"))
      .toBe(deliveryAreaMessage("DELIVERY_AREA_UNVERIFIED", "en"));
  });
});
