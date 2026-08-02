import { describe, it, expect } from "vitest";
import { autoBadgesFor, mergeBadges, slugifyBadge, BUILTIN_BADGES } from "../badges";

describe("autoBadgesFor", () => {
  it("marks a first-order customer as Nuevo", () => {
    expect(autoBadgesFor({ orderCount: 1, paidCount: 0 })).toEqual(["nuevo"]);
  });
  it("does not mark Nuevo with zero orders", () => {
    expect(autoBadgesFor({ orderCount: 0, paidCount: 0 })).toEqual([]);
  });
  it("marks 3+ paid orders as Frecuente", () => {
    expect(autoBadgesFor({ orderCount: 5, paidCount: 3 })).toEqual(["frecuente"]);
  });
  it("is neither at 2 orders / 2 paid", () => {
    expect(autoBadgesFor({ orderCount: 2, paidCount: 2 })).toEqual([]);
  });
});

describe("slugifyBadge", () => {
  it("slugifies accented labels", () => {
    expect(slugifyBadge("Café Fiel")).toBe("cafe-fiel");
  });
});

describe("mergeBadges", () => {
  it("keeps builtins and appends unique custom", () => {
    const merged = mergeBadges([{ id: "mayorista", label: "dup", color: "#000" }, { id: "gold", label: "Gold", color: "#e0a458" }]);
    expect(merged.length).toBe(BUILTIN_BADGES.length + 1);
    expect(merged.some((b) => b.id === "gold")).toBe(true);
  });
});
