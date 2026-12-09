import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CATALOG_BY_ID } from "../catalog";
import type { Product } from "../types";

const state = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  catalog: {} as Record<string, Product>,
  reserve: vi.fn(), email: vi.fn(), push: vi.fn(), catalogRead: vi.fn(), geocode: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/direccionServer", () => ({ comprobarDireccion: state.geocode, textoDeDireccion: (a: object) => JSON.stringify(a) }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => db, verifyBearer: async () => ({ uid: "test-customer", email: "customer@example.test" }) }));
vi.mock("@/lib/rateLimit", () => ({ clientIp: () => "offline", rateLimit: async () => ({ ok: true }), tooManyRequests: vi.fn() }));
vi.mock("@/lib/firebase/catalogServer", () => ({ getCatalogById: state.catalogRead }));
vi.mock("@/lib/orderReservation", () => ({ saveReservedOrder: state.reserve }));
vi.mock("@/lib/correosServer", () => ({ destinatariosDeAvisos: async () => [] }));
vi.mock("@/lib/push", () => ({ sendAdminPush: state.push }));
vi.mock("@/lib/email", () => ({ sendEmail: state.email, weeklySummaryEmail: () => ({}), subscriptionOrderEmail: () => ({ subject: "Test weekly order", html: "Test" }) }));
vi.mock("@/lib/orderNum", () => ({ nextOrderNum: async () => "TEST-1" }));

import { POST } from "@/app/api/subscription/route";
import { GET as weekly } from "@/app/api/cron/weekly-summary/route";

function doc(path: string) {
  return {
    path, id: path.split("/").at(-1)!,
    get: async () => snapshot(path),
    set: async (value: Record<string, unknown>, options?: { merge?: boolean; mergeFields?: string[] }) => {
      state.docs.set(path, { ...(options?.merge || options?.mergeFields ? state.docs.get(path) : {}), ...value });
    },
  };
}
function snapshot(path: string) {
  return { id: path.split("/").at(-1)!, ref: doc(path), exists: state.docs.has(path), data: () => state.docs.get(path) };
}
type Filter = [string, string, unknown];
function collection(path: string, filters: Filter[] = []) {
  return {
    doc: (id: string) => doc(`${path}/${id}`),
    where: (key: string, op: string, value: unknown) => collection(path, [...filters, [key, op, value]]),
    orderBy: () => collection(path, filters),
    limit: () => collection(path, filters),
    get: async () => {
      const docs = [...state.docs.keys()].filter(key => key.startsWith(`${path}/`) && key.split("/").length === 2)
        .map(snapshot).filter(s => filters.every(([key, op, value]) => {
          const current = s.data()?.[key];
          return op === "==" ? current === value : typeof current === "number" && typeof value === "number" && current >= value;
        }));
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  };
}
const db = { doc, collection };
const saved = () => state.docs.get("subscriptions/test-customer");
const submit = (items: unknown, fulfillment = "delivery", active = true) => POST(new Request("https://example.test/api/subscription", {
  method: "POST", body: JSON.stringify({ items, fulfillment, active }),
}));
const runWeekly = () => weekly(new Request("https://example.test/api/cron/weekly-summary", { headers: { authorization: "Bearer test-cron-only" } }));

beforeEach(() => {
  vi.clearAllMocks(); state.docs.clear();
  state.geocode.mockResolvedValue({ precision: "exacta", state: "NY", borough: "Manhattan", county: "New York County" });
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-12T13:00:00Z"));
  state.catalog = structuredClone(CATALOG_BY_ID);
  state.catalogRead.mockImplementation(async () => state.catalog);
  state.reserve.mockImplementation(async (ref: ReturnType<typeof doc>, data: Record<string, unknown>) => ref.set(data));
  state.email.mockResolvedValue(undefined); state.push.mockResolvedValue(undefined);
  vi.stubEnv("CRON_SECRET", "test-cron-only");
  state.docs.set("users/test-customer", { email: "customer@example.test", name: "Test", address: { line1: "Test address" } });
  state.docs.set("config/store", { deliveryFeeCents: 1000 });
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("subscription activation", () => {
  it("blocks Queens by default but accepts it when the admin enables that borough", async () => {
    state.geocode.mockResolvedValue({ precision: "exacta", state: "NY", borough: "Queens", county: "Queens County" });
    const blocked = await submit({ dl: 12 });
    expect(blocked.status).toBe(400);
    expect(await blocked.json()).toMatchObject({ issue: { code: "DELIVERY_OUTSIDE_AREA" } });
    expect(saved()).toBeUndefined();
    state.docs.set("config/store", { deliveryBoroughs: ["Queens"] });
    expect((await submit({ dl: 12 })).status).toBe(200);
    expect(saved()).toMatchObject({ fulfillment: "delivery", active: true });
  });
  it("rejects an out-of-state saved address when activating delivery", async () => {
    state.geocode.mockResolvedValue({ precision: "exacta", state: "NC" });
    const response = await submit({ dl: 12 });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ issue: { code: "DELIVERY_OUTSIDE_NY" } });
    expect(saved()).toBeUndefined(); expect(state.reserve).not.toHaveBeenCalled();
  });
  it("does not authorize a recurring delivery from an approximate NY match", async () => {
    state.geocode.mockResolvedValue({ precision: "aproximada", state: "NY" });
    expect((await submit({ dl: 12 })).status).toBe(503);
    expect(saved()).toBeUndefined(); expect(state.reserve).not.toHaveBeenCalled();
  });
  it("rejects the audited one-piece delivery before saving a subscription or reserving an order", async () => {
    const response = await submit({ dl: 1 });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ issue: { code: "DELIVERY_MINIMUM", missingUnits: 11 } });
    expect(saved()).toBeUndefined(); expect(state.reserve).not.toHaveBeenCalled(); expect(state.email).not.toHaveBeenCalled();
  });
  it.each(["pickup", "delivery"])("rejects one pastry cream in %s instead of increasing it silently", async fulfillment => {
    const response = await submit({ cp: 1, dl: 11 }, fulfillment);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ issue: { code: "PRODUCT_MINIMUM", minimumQty: 3 } });
    expect(saved()).toBeUndefined();
  });
  it("preserves a valid mixed half-dozen instead of rounding it to a full dozen", async () => {
    expect((await submit({ cf: 0.5, dl: 6 })).status).toBe(200);
    expect(saved()).toMatchObject({ items: { cf: 0.5, dl: 6 }, fulfillment: "delivery", active: true });
  });
  it("rejects a standalone half unless the catalog explicitly sells it on its own", async () => {
    expect((await submit({ cf: 0.5 }, "pickup")).status).toBe(400);
    state.catalog.cf.minQty = 0.5;
    expect((await submit({ cf: 0.5 }, "pickup")).status).toBe(200);
  });
  it.each([{ dl: 1.5 }, { dl: 51 }, { dl: "12" }, { dl: 12, invented: 1 }, []])("rejects malformed or unavailable selections: %j", async items => {
    expect((await submit(items)).status).toBe(400);
    expect(saved()).toBeUndefined();
  });
  it("allows pausing after a catalog change and keeps the saved quantities", async () => {
    state.docs.set("subscriptions/test-customer", { uid: "test-customer", active: true, items: { cp: 1 }, fulfillment: "delivery" });
    delete state.catalog.cp;
    expect((await submit({ cp: 1 }, "delivery", false)).status).toBe(200);
    expect(saved()).toMatchObject({ active: false, items: { cp: 1 } });
    expect(state.catalogRead).not.toHaveBeenCalled();
  });
});

describe("weekly catalog revalidation", () => {
  it("keeps existing orders when coverage closes but blocks a new outside-area renewal", async () => {
    await submit({ dl: 12 });
    const acceptedOrder = { userId: "test-customer", fulfillment: "delivery", paymentStatus: "paid", pickupDate: "2026-10-10", subscription: true };
    state.docs.set("orders/already-accepted", acceptedOrder);
    state.docs.set("config/store", { deliveryBoroughs: ["Brooklyn"] });
    await runWeekly();
    expect(state.reserve).not.toHaveBeenCalled();
    expect(state.docs.get("orders/already-accepted")).toEqual(acceptedOrder);
    expect(saved()).toMatchObject({ active: true, lastOrderIssue: { code: "DELIVERY_OUTSIDE_AREA" } });
  });
  it.each(["NC", null])("does not create a recurring delivery if its saved address now resolves to %s", async region => {
    await submit({ dl: 12 });
    state.geocode.mockResolvedValue(region ? { precision: "exacta", state: region } : null);
    await runWeekly();
    expect(state.reserve).not.toHaveBeenCalled(); expect(state.email).not.toHaveBeenCalled();
    expect(saved()).toMatchObject({ lastOrderIssue: { code: region ? "DELIVERY_OUTSIDE_NY" : "DELIVERY_AREA_UNVERIFIED" } });
  });
  it.each(["minimum", "hidden", "removed"])("does not create a partial order after a product becomes %s", async change => {
    expect((await submit({ cp: 3, dl: 9 })).status).toBe(200);
    if (change === "minimum") state.catalog.cp.minQty = 6;
    if (change === "hidden") state.catalog.cp.active = false;
    if (change === "removed") delete state.catalog.cp;
    const response = await runWeekly();
    expect(await response.json()).toMatchObject({ subOrders: 0 });
    expect(state.reserve).not.toHaveBeenCalled(); expect(state.email).not.toHaveBeenCalled();
    expect(saved()).toMatchObject({ active: true, items: { cp: 3, dl: 9 }, lastOrderIssue: { code: change === "minimum" ? "PRODUCT_MINIMUM" : "UNAVAILABLE_PRODUCT" } });
  });
  it("catches an old invalid delivery subscription even when it predates the API fix", async () => {
    state.docs.set("subscriptions/test-customer", { uid: "test-customer", active: true, items: { dl: 1 }, fulfillment: "delivery" });
    await runWeekly();
    expect(state.reserve).not.toHaveBeenCalled(); expect(state.email).not.toHaveBeenCalled();
    expect(saved()).toMatchObject({ lastOrderIssue: { code: "DELIVERY_MINIMUM", missingUnits: 11 } });
  });
  it("does not round up a saved half after the owner removes its half-dozen price", async () => {
    await submit({ cf: 0.5, dl: 6 }); state.catalog.cf.halfDozenPriceCents = null;
    await runWeekly();
    expect(state.reserve).not.toHaveBeenCalled();
    expect(saved()).toMatchObject({ lastOrderIssue: { code: "INVALID_QUANTITY" } });
  });
  it("does not switch a delivery subscription to pickup after the saved address is removed", async () => {
    await submit({ dl: 12 }); state.docs.set("users/test-customer", { email: "customer@example.test" });
    await runWeekly();
    expect(state.reserve).not.toHaveBeenCalled(); expect(state.email).not.toHaveBeenCalled();
    expect(saved()).toMatchObject({ fulfillment: "delivery", lastOrderIssue: { code: "MISSING_ADDRESS" } });
  });
  it("creates a valid order using current prices and preserves the selected half-dozen", async () => {
    await submit({ cf: 0.5, dl: 6 }); state.catalog.cf.halfDozenPriceCents = 1700;
    const response = await runWeekly();
    expect(await response.json()).toMatchObject({ subOrders: 1 });
    expect(state.reserve).toHaveBeenCalledTimes(1);
    expect(state.reserve.mock.calls[0][1]).toMatchObject({ fulfillment: "delivery", totalCents: 5550, items: [
      { productId: "cf", qty: 0.5, lineTotalCents: 1700 },
      { productId: "dl", qty: 6, lineTotalCents: 2850 },
    ] });
    expect(state.email).toHaveBeenCalledTimes(1);
  });
  it("clears the stored review reason only after the customer saves a valid selection", async () => {
    state.docs.set("subscriptions/test-customer", { uid: "test-customer", active: true, items: { cp: 1 }, fulfillment: "pickup", lastOrderIssue: { code: "PRODUCT_MINIMUM" } });
    expect((await submit({ cp: 1 }, "pickup")).status).toBe(400);
    expect(saved()?.lastOrderIssue).not.toBeNull();
    expect((await submit({ cp: 3 }, "pickup")).status).toBe(200);
    expect(saved()?.lastOrderIssue).toBeNull();
  });
});

describe("weekly service lead time", () => {
  it("allows a Friday 9 AM renewal for Saturday's 9 AM delivery window", async () => {
    vi.mocked(Date.now).mockReturnValue(Date.parse("2026-10-16T13:00:00Z"));
    await submit({ dl: 12 });
    expect(await (await runWeekly()).json()).toMatchObject({ subOrders: 1 });
    expect(state.reserve.mock.calls[0][1]).toMatchObject({ pickupDate: "2026-10-17", timeSlot: "morning", confirmedDate: null });
  });
  it("skips Saturday when a late Friday run leaves fewer than 24 hours", async () => {
    vi.mocked(Date.now).mockReturnValue(Date.parse("2026-10-16T19:00:00Z"));
    await submit({ dl: 12 });
    expect(await (await runWeekly()).json()).toMatchObject({ subOrders: 1 });
    expect(state.reserve.mock.calls[0][1]).toMatchObject({ pickupDate: "2026-10-18", confirmedDate: null, subscriptionWeek: "2026-10-16" });
  });

  it("does not create a late order when the only enabled delivery day is too soon", async () => {
    vi.mocked(Date.now).mockReturnValue(Date.parse("2026-10-16T19:00:00Z"));
    state.docs.set("config/store", { deliveryDays: [6] });
    await submit({ dl: 12 });
    expect(await (await runWeekly()).json()).toMatchObject({ subOrders: 0 });
    expect(state.reserve).not.toHaveBeenCalled();
    expect(state.email).not.toHaveBeenCalled();
    expect(state.push).toHaveBeenCalledWith("Suscripción sin fecha disponible", expect.stringContaining("24 horas"), expect.anything());
  });

  it.each([
    ["2026-10-15T04:00:00.000Z", 1],
    ["2026-10-15T04:00:00.001Z", 0],
    ["2026-10-16T13:00:00.000Z", 0],
  ])("keeps the Friday pickup batch and the inclusive cutoff at %s", async (at, count) => {
    vi.mocked(Date.now).mockReturnValue(Date.parse(at));
    await submit({ dl: 12 }, "pickup");
    expect(await (await runWeekly()).json()).toMatchObject({ subOrders: count });
    expect(state.reserve).toHaveBeenCalledTimes(count);
    if (count) expect(state.reserve.mock.calls[0][1]).toMatchObject({ pickupDate: "2026-10-16", subscriptionWeek: "2026-10-16" });
    else expect(state.email).not.toHaveBeenCalled();
  });

  it("uses Friday in New York when UTC has already moved into Saturday", async () => {
    vi.mocked(Date.now).mockReturnValue(Date.parse("2026-10-17T02:30:00Z"));
    await submit({ dl: 12 });
    expect(await (await runWeekly()).json()).toMatchObject({ subOrders: 1 });
    expect(state.reserve.mock.calls[0][1]).toMatchObject({ pickupDate: "2026-10-18", subscriptionWeek: "2026-10-16" });
  });
});


describe("weekly renewal safeguards", () => {
  it("keeps delivery payment closed until the team confirms the date", async () => {
    await submit({ dl: 12 });
    await runWeekly();
    expect(state.reserve.mock.calls[0][1]).toMatchObject({ fulfillment: "delivery", confirmedDate: null, dateConfirmedAt: null, paymentStatus: "pending" });
  });
  it("skips only the selected batch", async () => {
    await submit({ dl: 12 });
    state.docs.get("subscriptions/test-customer")!.skipWeek = "2026-10-16";
    await runWeekly();
    expect(state.reserve).not.toHaveBeenCalled();
    vi.mocked(Date.now).mockReturnValue(Date.parse("2026-10-19T13:00:00Z"));
    await runWeekly();
    expect(state.reserve).toHaveBeenCalledTimes(1);
  });
  it.each(["pending", "failed"])("does not accumulate orders while an earlier weekly order is %s", async paymentStatus => {
    await submit({ dl: 12 });
    state.docs.set("orders/old-week", { userId: "test-customer", subscription: true, paymentStatus, pickupDate: "2026-10-10" });
    await runWeekly();
    expect(state.reserve).not.toHaveBeenCalled();
    expect(saved()).toMatchObject({ lastOrderIssue: { code: "UNPAID_ORDER" } });
  });
  it.each(["paid", "cancelled"])("allows renewal after the earlier order was %s", async status => {
    await submit({ dl: 12 });
    state.docs.set("orders/old-week", { userId: "test-customer", subscription: true, paymentStatus: status === "paid" ? "paid" : "pending", cancelledAt: status === "cancelled" ? 1 : null });
    await runWeekly();
    expect(state.reserve).toHaveBeenCalledTimes(1);
  });
  it("records reservation failures in the customer account", async () => {
    await submit({ dl: 12 });
    state.reserve.mockRejectedValueOnce(new Error("No stock"));
    await runWeekly();
    expect(saved()).toMatchObject({ lastOrderIssue: { code: "RESERVATION_FAILED" } });
  });
});

it("allows pausing even when the page still has last week's schedule", async () => {
  state.docs.set("subscriptions/test-customer", { uid: "test-customer", active: true, items: { dl: 12 } });
  const response = await POST(new Request("https://example.test/api/subscription", { method: "POST", body: JSON.stringify({ active: false, skipWeek: "2026-10-09" }) }));
  expect(response.status).toBe(200);
  expect(saved()).toMatchObject({ active: false });
});
