import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "../types";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  verify: vi.fn(), get: vi.fn(), send: vi.fn(async (..._args: unknown[]) => true),
  guest: vi.fn(async () => null), disabled: vi.fn(async () => false),
}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => ({ doc: () => ({ get: mocks.get }) }), verifyBearer: mocks.verify }));
vi.mock("../emailDelivery", () => ({ sendTrackedEmail: mocks.send }));
vi.mock("../guest", () => ({ guestLinkForEmail: mocks.guest }));
vi.mock("../correosServer", () => ({ correoApagado: mocks.disabled }));
import { privatePickupDetails, pickupDetailsForEmail } from "../pickupDetailsServer";
import { GET } from "@/app/api/orders/pickup-details/route";
import { sendEmail, paymentConfirmedEmail, orderConfirmationEmail, statusChangeEmail, dateConfirmedEmail } from "../email";
import { publicStoreConfig } from "../storeConfig";

const ADDRESS = '10 Test Street, New York, NY';
const paid = { id: "order-1", userId: "owner", fulfillment: "pickup", paymentStatus: "paid", customerEmail: "buyer@example.test", cancelledAt: null, balanceDueCents: 0 } as Order;
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("PRIVATE_PICKUP_ADDRESS", ADDRESS);
  mocks.get.mockResolvedValue({ data: () => paid });
  mocks.verify.mockResolvedValue({ uid: "owner" });
  mocks.send.mockResolvedValue(true); mocks.disabled.mockResolvedValue(false);
});
afterEach(() => vi.unstubAllEnvs());
const request = (id = "order-1") => new Request(`https://www.notacroissant.com/api/orders/pickup-details?orderId=${encodeURIComponent(id)}`, { headers: { Authorization: "Bearer test" } });

describe("private pickup address", () => {
  it("is available for a paid pickup, including an existing order, without persisting it in public config", () => {
    expect(privatePickupDetails(paid)).toEqual({ address: ADDRESS, mapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ADDRESS)}` });
    expect(JSON.stringify(publicStoreConfig({ privatePickupAddress: ADDRESS, PRIVATE_PICKUP_ADDRESS: ADDRESS }))).not.toContain(ADDRESS);
  });
  it.each([
    { fulfillment: "delivery" }, { paymentStatus: "pending" }, { paymentStatus: "refunded" },
    { cancelledAt: 123 }, { balanceDueCents: 100 }, { paymentStatus: "pending", zelleProofUrl: "receipt", status: 2 },
  ])("does not expose the address for ineligible state %j", patch => {
    expect(privatePickupDetails({ ...paid, ...patch } as Order)).toBeNull();
  });
  it("has no public or hardcoded fallback", () => {
    vi.stubEnv("PRIVATE_PICKUP_ADDRESS", ""); expect(privatePickupDetails(paid)).toBeNull();
  });
  it("requires authentication before reading any order", async () => {
    mocks.verify.mockResolvedValue(null);
    const response = await GET(request()); expect(response.status).toBe(401); expect(mocks.get).not.toHaveBeenCalled();
    expect(await response.text()).not.toContain(ADDRESS);
  });
  it("rejects malformed order IDs before reading the database", async () => {
    expect((await GET(request("../other"))).status).toBe(400); expect(mocks.get).not.toHaveBeenCalled();
  });
  it("does not let another account obtain an address or discover an order", async () => {
    mocks.verify.mockResolvedValue({ uid: "stranger" });
    const response = await GET(request()); expect(response.status).toBe(404); expect(await response.text()).not.toContain(ADDRESS);
  });
  it("returns private no-store data only to the paid order owner", async () => {
    const response = await GET(request()); expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("vary")).toBe("Authorization");
    expect(await response.json()).toMatchObject({ pickupDetails: { address: ADDRESS } });
    mocks.get.mockResolvedValue({ data: () => ({ ...paid, paymentStatus: "pending" }) });
    expect(await (await GET(request())).json()).toEqual({ pickupDetails: null });
  });
  it("never sends pickup details to another recipient", async () => {
    expect(await pickupDetailsForEmail(paid.id, "someone@example.test")).toBeNull();
    expect(await pickupDetailsForEmail(paid.id, " Buyer@example.test ")).toMatchObject({ address: ADDRESS });
  });
  it.each(["en", "es"] as const)("includes the private address and directions in the paid pickup emails (%s)", async locale => {
    const templates = [paymentConfirmedEmail("NOT-1", 3000, locale), statusChangeEmail("NOT-1", 2, "pickup", locale), dateConfirmedEmail("NOT-1", "2026-11-26", "pickup", false, paid.id, locale)];
    for (const template of templates) {
      await sendEmail({ ...template, orderId: paid.id, to: paid.customerEmail });
      const message = mocks.send.mock.calls.at(-1)?.[0] as unknown as { html: string; text: string };
      expect(message.html).toContain(ADDRESS); expect(message.text).toContain(ADDRESS);
      expect(message.html).toContain(locale === "en" ? "Get directions" : "Cómo llegar");
      expect(message.html).toContain(locale === "en" ? "private residence" : "domicilio particular");
    }
  });
  it("keeps the unpaid order-created email and all delivery emails free of the home address", async () => {
    await sendEmail({ ...orderConfirmationEmail("NOT-1", 3000, true, "en", "pickup"), orderId: paid.id, to: paid.customerEmail });
    expect(JSON.stringify(mocks.send.mock.calls)).not.toContain(ADDRESS);
    mocks.get.mockResolvedValue({ data: () => ({ ...paid, fulfillment: "delivery" }) });
    await sendEmail({ ...paymentConfirmedEmail("NOT-1", 3000, "en"), orderId: paid.id, to: paid.customerEmail });
    expect(JSON.stringify(mocks.send.mock.calls)).not.toContain(ADDRESS);
  });
  it("escapes the configured address in email markup", async () => {
    vi.stubEnv("PRIVATE_PICKUP_ADDRESS", '<img src=x onerror="bad()"> & Test');
    await sendEmail({ ...paymentConfirmedEmail("NOT-1", 3000), orderId: paid.id, to: paid.customerEmail });
    const message = mocks.send.mock.calls.at(-1)?.[0] as unknown as { html: string };
    expect(message.html).not.toContain('<img src=x'); expect(message.html).toContain('&lt;img src=x');
  });
});
