import { describe, expect, it } from "vitest";
import { canOptimize } from "../imageHost";

describe("canOptimize", () => {
  it("allows the hosts next.config.mjs lists", () => {
    expect(canOptimize("https://firebasestorage.googleapis.com/v0/b/x/o/y?alt=media&token=z")).toBe(true);
    expect(canOptimize("https://www.notacroissant.com/hero.jpg")).toBe(true);
  });

  it("allows same-origin paths", () => {
    expect(canOptimize("/logo.png")).toBe(true);
  });

  it("rejects anything else, so the caller can fall back to <img>", () => {
    expect(canOptimize("https://images.unsplash.com/photo-1")).toBe(false);
    expect(canOptimize("https://notacroissant.com/hero.jpg")).toBe(false); // no www = a different host
    expect(canOptimize("http://firebasestorage.googleapis.com/x")).toBe(true); // host matches; scheme is next's problem
  });

  it("rejects empty and unparseable values instead of throwing", () => {
    expect(canOptimize("")).toBe(false);
    expect(canOptimize("   ")).toBe(false);
    expect(canOptimize("not a url")).toBe(false);
    expect(canOptimize(undefined as unknown as string)).toBe(false);
  });

  it("does not treat a protocol-relative URL as same-origin", () => {
    // "//evil.example/x.jpg" resolves to another host, not to our own path.
    expect(canOptimize("//evil.example/x.jpg")).toBe(false);
  });
});
