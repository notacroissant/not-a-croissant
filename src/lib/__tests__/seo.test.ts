import { describe, expect, it } from "vitest";
import { canonicalUrl, isSeoPage, jsonLd, languageAlternates, localeHref, packOffers, productJsonLd, productPath, seoMetadata } from "../seo";
import type { Product } from "../types";
const product: Product = { id: "cf", slug: "classic", nameEn: "Classic medialunas", nameEs: "Medialunas clásicas", emoji: "", sub: "", priceCents: 3000, unit: "dozen", dozenFactor: 1, active: true, sortOrder: 0, halfDozenPriceCents: 1500, wholesalePriceCents: 2000 };
describe("public SEO", () => {
  it("uses one production origin and drops tracking/private parameters from canonical URLs", () => {
    expect(canonicalUrl("/app?utm_source=ig&token=private#cart", "en")).toBe("https://www.notacroissant.com/app?lang=en");
    expect(canonicalUrl("/app?coupon=foo", "es")).toBe("https://www.notacroissant.com/app?lang=es");
  });
  it("preserves query and hash during a user language switch", () => {
    expect(localeHref("/app?coupon=TEAM#cart", "es")).toBe("/app?coupon=TEAM&lang=es#cart");
    expect(localeHref("/app?coupon=TEAM&lang=es#cart", "en")).toBe("/app?coupon=TEAM&lang=en#cart");
    expect(() => localeHref("https://outside.example/", "es")).toThrow();
  });
  it("has reciprocal English, Spanish and default alternates", () => {
    expect(languageAlternates("/medialunas")).toEqual({ en: "https://www.notacroissant.com/medialunas?lang=en", es: "https://www.notacroissant.com/medialunas?lang=es", "x-default": "https://www.notacroissant.com/medialunas?lang=en" });
  });
  it("never classifies checkout, orders, admin or APIs as SEO pages", () => {
    for (const path of ["/app/checkout", "/app/order", "/app/orders", "/app/admin", "/app/obrador", "/api/catalog", "/login"]) expect(isSeoPage(path)).toBe(false);
    for (const path of ["/", "/app", "/medialunas", "/catering", "/products/cf"]) expect(isSeoPage(path)).toBe(true);
  });
  it("uses stable product IDs and retail pack prices, not per-pastry division", () => {
    expect(productPath(product)).toBe("/products/cf");
    expect(packOffers(product, "en").map(p => [p.quantity, p.cents])).toEqual([[6, 1500], [12, 3000]]);
    const schema = productJsonLd(product, "en");
    expect(schema.offers.map(o => o.price)).toEqual(["15.00", "30.00"]);
    expect(JSON.stringify(schema)).not.toContain("wholesale");
    expect(schema).not.toHaveProperty("aggregateRating");
  });
  it("honors minimum unit packs and stock status", () => {
    const p = { ...product, id: "cp", unit: "unit" as const, priceCents: 475, minQty: 3, stock: 0 };
    expect(packOffers(p, "es")[0]).toMatchObject({ quantity: 3, cents: 1425 });
    expect(productJsonLd(p, "es").offers[0].availability).toBe("https://schema.org/OutOfStock");
  });
  it("escapes JSON-LD without changing parsed data", () => {
    const data = { name: "</script><script>alert(1)</script>&" };
    expect(jsonLd(data)).not.toContain("<");
    expect(JSON.parse(jsonLd(data))).toEqual(data);
  });
  it("sets unique canonical and social metadata", () => {
    const meta = seoMetadata("/app", "en", "Order medialunas", "Current menu");
    expect(meta.title).toBe("Order medialunas");
    expect(meta.alternates?.canonical).toBe("https://www.notacroissant.com/app?lang=en");
    expect(meta.openGraph).toHaveProperty("url", "https://www.notacroissant.com/app?lang=en");
  });
});
