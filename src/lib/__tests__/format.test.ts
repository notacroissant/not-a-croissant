import { afterEach, describe, it, expect, vi } from "vitest";
import { fmtCents, fmtCentsShort, fmtQty, fmtQtyUnit, parseQty, isPickupDateValid, minPickupDate, newYorkDateInput, newYorkDateStart, nextPickupDateChangeAt, formatAddress, mapsUrl, describeItems } from "../format";
import type { DeliveryAddress, OrderItem } from "../types";

afterEach(() => vi.unstubAllEnvs());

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

describe("24 real hours before the selected New York day starts", () => {
  const now = new Date("2026-01-01T12:00:00Z");
  it("rejects tomorrow when its midnight is less than 24 hours away", () => {
    expect(isPickupDateValid("2026-01-01", now)).toBe(false);
    expect(isPickupDateValid("2026-01-02", now)).toBe(false);
    expect(minPickupDate(now)).toBe("2026-01-03");
  });
  it("accepts a day whose New York midnight is at least 24 hours away", () => {
    expect(isPickupDateValid("2026-01-03", now)).toBe(true);
    expect(isPickupDateValid("2026-01-10", now)).toBe(true);
  });
  it.each([
    ["2026-10-10T03:59:59.999Z", true, "2026-10-11"],
    ["2026-10-10T04:00:00.000Z", true, "2026-10-11"],
    ["2026-10-10T04:00:00.001Z", false, "2026-10-12"],
  ])("enforces the inclusive millisecond boundary at %s", (at, valid, minimum) => {
    expect(isPickupDateValid("2026-10-11", new Date(at))).toBe(valid);
    expect(minPickupDate(new Date(at))).toBe(minimum);
  });
  it("exposes the exact next change for a form left open across the cutoff", () => {
    const now = new Date("2026-10-10T03:00:00Z");
    const change = nextPickupDateChangeAt(now)!;
    expect(change).toBe(Date.parse("2026-10-10T04:00:00.001Z"));
    expect(minPickupDate(new Date(change - 1))).toBe("2026-10-11");
    expect(minPickupDate(new Date(change))).toBe("2026-10-12");
  });
});

describe("New York service dates", () => {
  it("keeps the local evening date when UTC is already tomorrow", () => {
    const now = new Date("2026-10-10T02:30:00Z");
    expect(newYorkDateInput(now)).toBe("2026-10-09");
    expect(minPickupDate(now)).toBe("2026-10-11");
    expect(isPickupDateValid("2026-10-09", now)).toBe(false);
    expect(isPickupDateValid("2026-10-10", now)).toBe(false);
    expect(isPickupDateValid("2026-10-11", now)).toBe(true);
  });

  it("does not accept the 23-hour spring day as 24 hours", () => {
    const spring = newYorkDateStart("2026-03-08")!;
    expect(spring).toBe(Date.parse("2026-03-08T05:00:00Z"));
    expect(newYorkDateStart("2026-03-09")! - spring).toBe(23 * 60 * 60 * 1000);
    expect(isPickupDateValid("2026-03-09", new Date(spring))).toBe(false);
    expect(minPickupDate(new Date(spring))).toBe("2026-03-10");
    expect(minPickupDate(new Date("2026-03-08T04:00:00.000Z"))).toBe("2026-03-09");
    expect(minPickupDate(new Date("2026-03-08T04:00:00.001Z"))).toBe("2026-03-10");
  });

  it("accepts the 25-hour autumn day without making today available", () => {
    const autumn = newYorkDateStart("2026-11-01")!;
    expect(autumn).toBe(Date.parse("2026-11-01T04:00:00Z"));
    expect(newYorkDateStart("2026-11-02")! - autumn).toBe(25 * 60 * 60 * 1000);
    expect(isPickupDateValid("2026-11-02", new Date(autumn))).toBe(true);
    expect(isPickupDateValid("2026-11-01", new Date(autumn))).toBe(false);
    expect(minPickupDate(new Date("2026-11-01T04:30:00Z"))).toBe("2026-11-02");
    const change = nextPickupDateChangeAt(new Date(autumn))!;
    expect(change).toBe(Date.parse("2026-11-01T05:00:00.001Z"));
    expect(minPickupDate(new Date(change - 1))).toBe("2026-11-02");
    expect(minPickupDate(new Date(change))).toBe("2026-11-03");
  });

  it.each(["UTC", "Pacific/Honolulu", "Asia/Tokyo"])("does not use the runtime timezone %s", timezone => {
    vi.stubEnv("TZ", timezone);
    expect(minPickupDate(new Date("2026-10-10T02:30:00Z"))).toBe("2026-10-11");
    expect(newYorkDateStart("2026-11-02")).toBe(Date.parse("2026-11-02T05:00:00Z"));
  });

  it("keeps leap days and year transitions as calendar dates", () => {
    expect(minPickupDate(new Date("2028-02-28T05:00:00Z"))).toBe("2028-02-29");
    expect(minPickupDate(new Date("2026-12-31T05:00:00Z"))).toBe("2027-01-01");
    expect(minPickupDate(new Date("2026-12-31T05:00:00.001Z"))).toBe("2027-01-02");
  });

  it("rejects impossible calendar dates rather than normalizing them", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    for (const date of ["", "2026-02-30", "2026-13-01", "2026-2-03", "2026-00-10", "Infinity", "2026-10-11T00:00:00Z"]) {
      expect(isPickupDateValid(date, now)).toBe(false);
      expect(newYorkDateStart(date)).toBeNull();
    }
  });

  it.each([NaN, Infinity, -Infinity, 8_640_000_000_000_000])("fails closed for an invalid or unsupported clock %s", value => {
    const now = new Date(value);
    expect(minPickupDate(now)).toBe("");
    expect(isPickupDateValid("2026-10-11", now)).toBe(false);
    expect(nextPickupDateChangeAt(now)).toBeNull();
  });

  it("does not produce an invalid five-digit year at the last supported date", () => {
    expect(minPickupDate(new Date("9999-12-30T06:00:00Z"))).toBe("");
    expect(newYorkDateStart("10000-01-01")).toBeNull();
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

describe("fmtQtyUnit", () => {
  it("dice la media como fracción, no como 0.5", () => {
    expect(fmtQtyUnit("dozen", 0.5)).toBe("½ doc");
    expect(fmtQtyUnit("dozen", 1.5)).toBe("1½ doc");
    expect(fmtQtyUnit("dozen", 2)).toBe("2 doc");
  });
  it("las unidades que suman docenas justas se leen en docenas", () => {
    expect(fmtQtyUnit("unit", 6)).toBe("6 u");
    expect(fmtQtyUnit("unit", 12)).toBe("1 doc");
    expect(fmtQtyUnit("unit", 24)).toBe("2 doc");
    expect(fmtQtyUnit("unit", 14)).toBe("14 u");
  });
  it("en inglés usa dz", () => {
    expect(fmtQtyUnit("dozen", 0.5, "en")).toBe("½ dz");
    expect(fmtQtyUnit("unit", 12, "en")).toBe("1 dz");
  });
});

describe("parseQty", () => {
  it("lee la media escrita como fraccion, como decimal y con coma", () => {
    expect(parseQty("½")).toBe(0.5);
    expect(parseQty("0.5")).toBe(0.5);
    expect(parseQty(",5")).toBe(0.5);
    expect(parseQty(" 0,5 ")).toBe(0.5);
  });
  it("hace ida y vuelta con fmtQty", () => {
    for (const n of [0.5, 1, 1.5, 2, 2.5, 3, 10.5]) {
      expect(parseQty(fmtQty(n))).toBe(n);
    }
  });
  it("devuelve NaN para lo que no se puede leer", () => {
    expect(parseQty("")).toBeNaN();
    expect(parseQty("dos")).toBeNaN();
    expect(parseQty("x½")).toBeNaN();
  });
});
