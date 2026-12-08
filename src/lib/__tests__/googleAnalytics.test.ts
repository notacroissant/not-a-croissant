import { describe, expect, it } from "vitest";
import { googlePublicPage, googlePublicReferrer } from "../googleAnalytics";

describe("Google Analytics public URL boundary", () => {
  const origin = "https://www.notacroissant.com";
  it("uses a fixed public page title and removes every URL parameter and fragment", () => {
    expect(googlePublicPage(origin + "/app?email=private%40example.com&token=secret#private"))
      .toEqual({ page_location: origin + "/app", page_title: "Shop" });
  });
  it.each(["/app/admin", "/app/order", "/app/order/private", "/app/checkout", "/app/account", "/products/private", "/api/analytics/funnel", "/constructor"])("rejects %s", path => {
    expect(googlePublicPage(origin + path)).toBeNull();
  });
  it("rejects previews and external hosts", () => {
    expect(googlePublicPage("https://not-a-croissant.vercel.app/")).toBeNull();
    expect(googlePublicPage("https://www.notacroissant.com.example.com/")).toBeNull();
  });
  it("never returns a referrer path, query or fragment", () => {
    expect(googlePublicReferrer("https://example.com/private?secret=1#hidden")).toBe("https://example.com/");
    expect(googlePublicReferrer("javascript:alert(1)")).toBe("");
    expect(googlePublicReferrer("")).toBe("");
  });
});
