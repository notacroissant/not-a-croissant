import { describe, it, expect } from "vitest";
import { fmtCents, fmtCentsShort, isPickupDateValid, formatAddress, mapsUrl, describeItems } from "../format";
import type { DeliveryAddress, OrderItem } from "../types";

describe("money formatting", () => {
  it("fmtCents always shows two decimals", () => {
    expect(fmtCents(2500)).toBe("$25.00");
    expect(fmtCents(2450)).toBe("$24.50");
    expect(fmtCents(0)).toBe("$0.00");
  });

  it("fmtCentsShort drops trailing .00", () => {
    expect(fmtCentsShort(2500)).toBe("$25");
    expect(fmtCentsShort(2450)).toBe("$24.50");
  });
});

describe("isPickupDateValid (72h rule)", () => {
  const now = new Date("2026-01-01T12:00:00");
  it("rejects dates less than 72h out", () => {
    expect(isPickupDateValid("2026-01-01", now)).toBe(false);
    expect(isPickupDateValid("2026-01-03", now)).toBe(false);
  });
  it("accepts dates at least 72h out (by day boundary)", () => {
    expect(isPickupDateValid("2026-01-04", now)).toBe(true);
    expect(isPickupDateValid("2026-01-10", now)).toBe(true);
  });
  it("rejects empty input", () => {
    expect(isPickupDateValid("", now)).toBe(false);
  });
});

describe("address helpers", () => {
  const addr: DeliveryAddress = {
    line1: "123 Bedford Ave",
    line2: "Apt 4",
    city: "Brooklyn",
    zip: "11211",
    instructions: null,
    lat: null,
    lng: null,
  };

  it("formats a one-line address", () => {
    expect(formatAddress(addr)).toBe("123 Bedford Ave, Apt 4 · Brooklyn 11211");
  });

  it("builds a keyless Google Maps directions URL", () => {
    const url = mapsUrl(addr);
    expect(url).toContain("https://www.google.com/maps/dir/");
    expect(url).toContain(encodeURIComponent("123 Bedford Ave"));
  });
});

describe("describeItems", () => {
  it("summarizes cart lines", () => {
    const items: OrderItem[] = [
      { productId: "cf", name: "Clásicas fresh", emoji: "🥐", unit: "dozen", qty: 1, unitPriceCents: 2500, lineTotalCents: 2500 },
      { productId: "dl", name: "Rellenas dulce de leche", emoji: "🍫", unit: "unit", qty: 2, unitPriceCents: 400, lineTotalCents: 800 },
    ];
    const desc = describeItems(items);
    expect(desc).toContain("1 doz");
    expect(desc).toContain("2×");
    expect(desc).toContain("·");
  });

  it("ignores zero-qty lines", () => {
    const items: OrderItem[] = [
      { productId: "cf", name: "Clásicas fresh", emoji: "🥐", unit: "dozen", qty: 0, unitPriceCents: 2500, lineTotalCents: 0 },
    ];
    expect(describeItems(items)).toBe("");
  });
});
