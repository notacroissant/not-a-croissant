import { describe, it, expect } from "vitest";
import { fmtCents, fmtCentsShort, fmtQty, fmtQtyUnit, parseQty, isPickupDateValid, minPickupDate, newYorkDateInput, formatAddress, mapsUrl, describeItems } from "../format";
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

describe("isPickupDateValid (24h rule)", () => {
  const now = new Date("2026-01-01T12:00:00");
  it("rejects dates less than 24h out", () => {
    expect(isPickupDateValid("2026-01-01", now)).toBe(false);
  });
  it("accepts dates at least 24h out (by day boundary)", () => {
    expect(isPickupDateValid("2026-01-02", now)).toBe(true);
    expect(isPickupDateValid("2026-01-10", now)).toBe(true);
  });
  it("rejects empty input", () => {
    expect(isPickupDateValid("", now)).toBe(false);
  });
});

describe("New York candidate dates", () => {
  it("keeps the local evening date when UTC is already tomorrow", () => {
    const now = new Date("2026-10-10T02:30:00Z");
    expect(newYorkDateInput(now)).toBe("2026-10-09");
    expect(minPickupDate(now)).toBe("2026-10-10");
    expect(isPickupDateValid("2026-10-09", now)).toBe(false);
    expect(isPickupDateValid("2026-10-10", now)).toBe(true);
  });

  it("uses New York DST when deriving the candidate day", () => {
    expect(minPickupDate(new Date("2026-03-08T04:30:00Z"))).toBe("2026-03-09");
    expect(minPickupDate(new Date("2026-11-01T04:30:00Z"))).toBe("2026-11-01");
  });

  it("rejects impossible calendar dates rather than normalizing them", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    for (const date of ["2026-02-30", "2026-13-01", "2026-2-03", "2026-00-10"]) {
      expect(isPickupDateValid(date, now)).toBe(false);
    }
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
