import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicStoreConfig } from "../storeConfig";
import { primerosLibres, avisoDeFecha } from "@/components/useAgenda";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => ({ doc: () => ({ get }) }) }));
import { GET } from "@/app/api/store/route";

beforeEach(() => vi.clearAllMocks());

describe("public ordering information", () => {
  it("exposes customer settings without internal business data", async () => {
    get.mockResolvedValue({ data: () => ({ preordersOpen: false, pickupPoints: ["NYC pickup"], deliveryFeeCents: 875, staffNotes: "private", googleCalendarRefreshToken: "secret", maxDozensPerDay: 50 }) });
    const response = await GET();
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data).toMatchObject({ preordersOpen: false, deliveryFeeCents: 875, pickupPoints: ["NYC pickup"] });
    expect(Object.keys(data).sort()).toEqual(["deliveryDays", "deliveryExceptions", "deliveryWindowStart", "deliveryWindowEnd", "deliveryBoroughs", "cardFeePct", "closedMessage", "deliveryFeeCents", "pickupPoints", "preordersOpen", "zelleName", "zelleRecipient"].sort());
  });
  it("reports an unavailable service instead of advertising defaults as live", async () => {
    get.mockRejectedValue(new Error("offline"));
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).not.toHaveProperty("preordersOpen");
  });
  it("preserves free delivery and trims only valid pickup locations", () => {
    expect(publicStoreConfig({ deliveryFeeCents: 0, pickupPoints: [null, "", "  Midtown  "] })).toMatchObject({ deliveryFeeCents: 0, pickupPoints: ["Midtown"] });
  });
  it("never returns non-finite charges", () => {
    const cfg = publicStoreConfig({ deliveryFeeCents: Infinity, cardFeePct: NaN });
    expect(Number.isFinite(cfg.deliveryFeeCents)).toBe(true);
    expect(cfg.cardFeePct).toBe(0);
  });
});

describe("dates shown before checkout", () => {
  const days = [
    { fecha: "2026-09-15", estado: "libre" as const, quedan: 5 },
    { fecha: "2026-09-16", estado: "cerrado" as const, quedan: 0 },
    { fecha: "2026-09-17", estado: "queda-poco" as const, quedan: 1 },
    { fecha: "2026-09-18", estado: "libre" as const, quedan: 5 },
  ];
  it("excludes dates before the lead time, closures and insufficient capacity", () => {
    expect(primerosLibres(days, 2, 3, "2026-09-16")).toEqual(["2026-09-18"]);
  });
  it("includes the first eligible date when the quantity fits", () => {
    expect(primerosLibres(days, 1, 3, "2026-09-17")).toEqual(["2026-09-17", "2026-09-18"]);
  });
  it("explains a closed date in the customer's language", () => {
    expect(avisoDeFecha(days, "2026-09-16", 1, "en")).toMatch(/not baking/);
  });
});
