import { describe, expect, it } from "vitest";
import { promotionCode, promotionDestination, promotionUrl, readPromotionSelection, PROMOTION_TTL_MS } from "../promotionLink";
import { GET } from "@/app/promo/[code]/route";
describe("shareable promotion URLs", () => {
  it("normalizes only valid codes without truncation or unsafe path characters", () => {
    expect(promotionUrl(" malvinas ")).toBe("https://www.notacroissant.com/promo/MALVINAS");
    expect(promotionCode("TEAM_5-OFF")).toBe("TEAM_5-OFF");
    for (const code of ["AB", "A".repeat(41), "A/B", "<script>", "NOT 5", "https://bad.example", null]) expect(promotionCode(code)).toBeNull();
    expect(() => promotionUrl("A".repeat(41))).toThrow();
  });
  it("forwards language and campaign attribution, never private or redirect parameters", () => {
    const path = promotionDestination("REDHOOK", new URLSearchParams("lang=es&utm_source=socio&next=https://bad.example&order=private&token=secret&discount=9999"));
    const url = new URL(path, "https://www.notacroissant.com");
    expect(url.pathname).toBe("/app");
    expect(Object.fromEntries(url.searchParams)).toEqual({ promo: "REDHOOK", lang: "es", utm_source: "socio" });
  });
  it("redirects without granting benefits or caching a promotion visit", async () => {
    const res = await GET(new Request("https://www.notacroissant.com/promo/malvinas?lang=en"), { params: Promise.resolve({ code: "malvinas" }) });
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://www.notacroissant.com/app?promo=MALVINAS&lang=en");
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(res.headers.get("set-cookie")).toBeNull();
  });
  it("opens the Thanksgiving offer directly at checkout without losing attribution", async () => {
    const url = promotionDestination("thanksnot35", new URLSearchParams("lang=en&utm_source=instagram"));
    expect(url).toBe("/app/checkout?promo=THANKSNOT35&lang=en&utm_source=instagram");
    const response = await GET(new Request("https://www.notacroissant.com/promo/THANKSNOT35"), { params: Promise.resolve({ code: "THANKSNOT35" }) });
    expect(response.headers.get("location")).toBe("https://www.notacroissant.com/app/checkout?promo=THANKSNOT35");
    expect(response.headers.get("set-cookie")).toBeNull();
  });
  it("redirects invalid codes with an honest error instead of a truncated offer", async () => {
    const res = await GET(new Request("https://www.notacroissant.com/promo/invalid"), { params: Promise.resolve({ code: "A".repeat(41) }) });
    expect(res.headers.get("location")).toBe("https://www.notacroissant.com/app?promo_error=invalid");
  });
  it("persists only code and a bounded expiry, never an approval or price", () => {
    const now = 100000;
    expect(readPromotionSelection(JSON.stringify({ code: "TEAM5", expiresAt: now + 1000, approved: true, discountCents: 999999 }), now)).toEqual({ code: "TEAM5", expiresAt: now + 1000 });
    for (const raw of ["broken", "null", JSON.stringify({ code: "TEAM5", expiresAt: now }), JSON.stringify({ code: "TEAM5", expiresAt: now + PROMOTION_TTL_MS * 2 })]) expect(readPromotionSelection(raw, now)).toBeNull();
  });
});
