import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order } from "../types";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("google-auth-library", () => ({
  JWT: class {
    async authorize() { return { access_token: "test-token", expiry_date: Date.now() + 3600000 }; }
  },
}));

const request = vi.fn<typeof fetch>();
const order = {
  id: "calendar-test", customerName: "Ana", fulfillment: "pickup",
  pickupDate: "2026-11-30", confirmedDate: null, cancelledAt: null,
  paymentStatus: "paid", items: [],
  address: { line1: "Old customer address", city: "Brooklyn", zip: "11211", instructions: "Old delivery instructions" },
} as unknown as Order;

beforeEach(() => {
  vi.resetModules();
  request.mockReset();
  vi.stubGlobal("fetch", request);
  vi.stubEnv("GOOGLE_CALENDAR_ID", "test-calendar");
  vi.stubEnv("FIREBASE_ADMIN_CLIENT_EMAIL", "test@example.com");
  vi.stubEnv("FIREBASE_ADMIN_PRIVATE_KEY", "test-only");
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

function payload(index = 0) {
  return JSON.parse(request.mock.calls[index][1]!.body as string);
}

describe("calendar fulfillment sync", () => {
  it("creates a green, all-day pickup when no event exists", async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 404 }));
    request.mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const { sincronizarEntrega } = await import("../gcal");
    expect(await sincronizarEntrega(order)).toBe(true);
    expect(request.mock.calls.map(call => call[1]?.method)).toEqual(["PUT", "POST"]);
    expect(payload(1)).toMatchObject({
      summary: "🛍️ PICKUP · Ana", colorId: "10", location: "",
      start: { date: "2026-11-30" }, end: { date: "2026-12-01" },
      reminders: { useDefault: false },
    });
    expect(payload(1).description).not.toContain("Old customer address");
    expect(payload(1).attendees).toBeUndefined();
  });

  it("reuses the same event when switching service and rescheduling", async () => {
    request.mockImplementation(async () => new Response("{}", { status: 200 }));
    const { sincronizarEntrega } = await import("../gcal");
    await sincronizarEntrega({ ...order, fulfillment: "delivery" });
    await sincronizarEntrega({ ...order, confirmedDate: "2026-12-02" });
    expect(request.mock.calls[0][0]).toBe(request.mock.calls[1][0]);
    expect(payload(0)).toMatchObject({ colorId: "9", summary: "🚚 DELIVERY · Ana" });
    expect(payload(0).location).toContain("Old customer address");
    expect(payload(1)).toMatchObject({ colorId: "10", location: "", start: { date: "2026-12-02" } });
    expect(request.mock.calls.every(call => call[1]?.method === "PUT")).toBe(true);
  });

  it("removes an unpaid delivery and creates it on the original date when paid", async () => {
    request.mockResolvedValueOnce(new Response(null, { status: 204 }));
    request.mockResolvedValueOnce(new Response(null, { status: 410 }));
    request.mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const { sincronizarEntrega } = await import("../gcal");
    const delivery = { ...order, fulfillment: "delivery" as const, confirmedDate: "2026-12-05", timeSlot: "morning" as const, deliveryWindowStart: "09:00", deliveryWindowEnd: "12:00" };
    expect(await sincronizarEntrega({ ...delivery, paymentStatus: "pending" })).toBe(true);
    expect(await sincronizarEntrega(delivery)).toBe(true);
    expect(request.mock.calls.map(call => call[1]?.method)).toEqual(["DELETE", "PUT", "POST"]);
    expect(request.mock.calls[0][0]).toBe(request.mock.calls[1][0]);
    expect(payload(2)).toMatchObject({ status: "confirmed", start: { dateTime: "2026-12-05T09:00:00", timeZone: "America/New_York" }, end: { dateTime: "2026-12-05T12:00:00", timeZone: "America/New_York" } });
    expect(payload(2).start.date).toBeUndefined();
    expect(payload(2).end.date).toBeUndefined();
    request.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await sincronizarEntrega({ ...delivery, cancelledAt: 123 })).toBe(true);
    expect(request.mock.calls[3][0]).toBe(request.mock.calls[0][0]);
    expect(request.mock.calls[3][1]?.method).toBe("DELETE");
  });

  it.each(["2026-12-19", "2027-07-10", "2027-03-14", "2027-11-07"])("keeps 9–12 in New York on %s, letting Google resolve daylight saving", async date => {
    vi.stubEnv("TZ", "Pacific/Honolulu");
    request.mockImplementation(async () => new Response("{}", { status: 200 }));
    const { sincronizarEntrega } = await import("../gcal");
    const delivery = { ...order, fulfillment: "delivery" as const, timeSlot: "morning" as const, confirmedDate: date, deliveryWindowStart: "09:00", deliveryWindowEnd: "12:00" };
    // Upgrade an existing all-day event and then retry: same id and PUT path.
    await sincronizarEntrega({ ...delivery, deliveryWindowStart: undefined, deliveryWindowEnd: undefined });
    await sincronizarEntrega(delivery);
    await sincronizarEntrega(delivery);
    expect(payload(0).start).toEqual({ date });
    expect(payload(1).start).toEqual({ dateTime: `${date}T09:00:00`, timeZone: "America/New_York" });
    expect(payload(1).end).toEqual({ dateTime: `${date}T12:00:00`, timeZone: "America/New_York" });
    expect(payload(2)).toEqual(payload(1));
    expect(new Set(request.mock.calls.map(call => call[0])).size).toBe(1);
    expect(request.mock.calls.every(call => call[1]?.method === "PUT")).toBe(true);
    await sincronizarEntrega({ ...delivery, fulfillment: "pickup" });
    expect(payload(3).start).toEqual({ date });
    expect(payload(3).end.dateTime).toBeUndefined();
  });

  it.each([
    { cancelledAt: 123 },
    { pickupDate: null, confirmedDate: null },
  ])("deletes a pickup event after cancellation or removal of its date: %j", async patch => {
    request.mockResolvedValue(new Response(null, { status: 204 }));
    const { sincronizarEntrega } = await import("../gcal");
    expect(await sincronizarEntrega({ ...order, ...patch })).toBe(true);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1]?.method).toBe("DELETE");
  });
});
