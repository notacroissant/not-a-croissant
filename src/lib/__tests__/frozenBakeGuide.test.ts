import { describe, expect, it } from "vitest";
import { BAKE_AT_HOME_URL, frozenBakeGuideEmailSection, orderHasFrozenClassics } from "../frozenBakeGuide";

describe("frozen medialuna customer guide", () => {
  it("detects the frozen catalog product by stable ID, including mixed baskets", () => {
    expect(orderHasFrozenClassics(null)).toBe(false);
    expect(orderHasFrozenClassics(undefined)).toBe(false);
    expect(orderHasFrozenClassics([])).toBe(false);
    expect(orderHasFrozenClassics([{ productId: "cf" }, { productId: "dl" }])).toBe(false);
    expect(orderHasFrozenClassics([{ productId: "cf" }, { productId: "cz" }])).toBe(true);
    expect(orderHasFrozenClassics([{ productId: "cz" }])).toBe(true);
    expect(orderHasFrozenClassics([{ productId: "cz-other" }])).toBe(false);
  });

  it.each(["en", "es"] as const)("links the right language and warns about vacuum packing (%s)", locale => {
    const body = frozenBakeGuideEmailSection(locale);
    expect(body).toContain(`${BAKE_AT_HOME_URL}?lang=${locale}`);
    expect(body).toContain("href=");
    expect(body).toContain(locale === "en" ? "vacuum-sealed" : "envasadas al vacío");
    expect(body).toContain(locale === "en" ? "never in the sealed bag" : "nunca dentro del envase cerrado");
  });
});
