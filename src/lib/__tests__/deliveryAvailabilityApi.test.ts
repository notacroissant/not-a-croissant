import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ get: vi.fn(), geocode: vi.fn(), rate: vi.fn(), auth: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({
  adminDb: () => ({ doc: (path: string) => { if (path !== "config/store") throw new Error("Unexpected database access"); return { get: mocks.get }; } }),
  verifyBearer: mocks.auth,
}));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "127.0.0.1", rateLimit: mocks.rate }));
vi.mock("@/lib/direccionServer", () => ({ comprobarDireccion: mocks.geocode, textoDeDireccion: (body: object) => JSON.stringify(body) }));
import { POST } from "@/app/api/delivery/availability/route";

const address = { line1: "123 Grand St", city: "Brooklyn", zip: "11211" };
const resolved = { ...address, precision: "exacta", state: "NY", borough: "Brooklyn", county: "Kings County",
  lat: 40.7143, lng: -73.9613, formateada: "123 Grand St, Brooklyn, NY 11211, USA", problema: "" };
const request = (body: unknown = address, headers: Record<string, string> = {}) => new Request("https://example.test/api/delivery/availability", {
  method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.get.mockResolvedValue({ data: () => ({}) });
  mocks.geocode.mockResolvedValue(resolved);
  mocks.rate.mockResolvedValue({ ok: true, retryAfterSec: 0 });
});

describe("anonymous delivery coverage preview", () => {
  it("returns a normalized usable address before sign-in, with no customer/order access", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ coverage: "eligible", code: null,
      address: { ...address, state: "NY", borough: "Brooklyn", lat: resolved.lat, lng: resolved.lng }, formattedAddress: resolved.formateada });
    expect(mocks.auth).not.toHaveBeenCalled();
    expect(mocks.get).toHaveBeenCalledTimes(1);
    expect(mocks.geocode).toHaveBeenCalledTimes(1);
  });
  it("returns outside distinctly and ignores submitted state, borough, pin and admin exception", async () => {
    mocks.geocode.mockResolvedValue({ ...resolved, borough: "Queens", county: "Queens County" });
    const response = await POST(request({ ...address, state: "NY", borough: "Manhattan", lat: 40.7, lng: -74, deliveryAreaException: true }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ coverage: "outside", code: "DELIVERY_OUTSIDE_AREA", address: { borough: "Queens" } });
    expect(mocks.geocode).toHaveBeenCalledWith(JSON.stringify(address));
  });
  it("reads the current store coverage for every request", async () => {
    mocks.geocode.mockResolvedValue({ ...resolved, borough: "Queens", county: "Queens County" });
    expect((await (await POST(request())).json()).coverage).toBe("outside");
    mocks.get.mockResolvedValue({ data: () => ({ deliveryBoroughs: ["Queens"] }) });
    expect((await (await POST(request())).json()).coverage).toBe("eligible");
    expect(mocks.get).toHaveBeenCalledTimes(2);
  });
  it.each([null, { ...resolved, state: "" }, { ...resolved, borough: "", county: "" }, { ...resolved, precision: "aproximada" }, { ...resolved, lat: null }])("does not authorize an unavailable or inexact address: %j", async result => {
    mocks.geocode.mockResolvedValue(result);
    const response = await POST(request({ ...address, locale: "en" }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ coverage: "unverified", code: "DELIVERY_AREA_UNVERIFIED", address: null, message: expect.stringContaining("could not verify") });
  });
  it("fails closed before Maps if store configuration cannot be read", async () => {
    mocks.get.mockRejectedValue(new Error("unavailable"));
    const response = await POST(request());
    expect(response.status).toBe(503); expect(mocks.geocode).not.toHaveBeenCalled();
  });
});

describe("bounded anonymous Maps usage", () => {
  it.each([null, [], { ...address, line1: "" }, { ...address, city: "x".repeat(81) }, { ...address, zip: "112" }, { ...address, line1: "bad\naddress" }, { ...address, locale: "fr" }])("rejects malformed data before any paid lookup: %j", async body => {
    expect((await POST(request(body))).status).toBe(400);
    expect(mocks.rate).not.toHaveBeenCalled(); expect(mocks.geocode).not.toHaveBeenCalled();
  });
  it("bounds actual bytes even when Content-Length is omitted", async () => {
    expect((await POST(request({ ...address, extra: "x".repeat(2_049) }))).status).toBe(400);
    expect((await POST(request(address, { "Content-Length": "9999" }))).status).toBe(400);
    expect(mocks.geocode).not.toHaveBeenCalled();
  });
  it("applies the IP limit before Maps and exposes Retry-After", async () => {
    mocks.rate.mockResolvedValue({ ok: false, retryAfterSec: 12 });
    const response = await POST(request());
    expect(response.status).toBe(429); expect(response.headers.get("retry-after")).toBe("12");
    expect(mocks.rate).toHaveBeenCalledTimes(1); expect(mocks.geocode).not.toHaveBeenCalled();
    expect(mocks.auth).not.toHaveBeenCalled();
  });
  it("has a shared cost ceiling across callers", async () => {
    mocks.rate.mockResolvedValueOnce({ ok: true, retryAfterSec: 0 }).mockResolvedValueOnce({ ok: false, retryAfterSec: 60 });
    expect((await POST(request())).status).toBe(429);
    expect(mocks.rate).toHaveBeenCalledWith("delivery-availability-global", 1_000, 3_600_000);
    expect(mocks.geocode).not.toHaveBeenCalled();
  });
});
