import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/firebase/admin", () => ({ adminDb: () => ({}) }));
vi.mock("firebase-admin/app", () => ({ getApps: () => [{ options: { credential: { getAccessToken: async () => ({ access_token: "test-token" }) } } }] }));
import { textoDeImagen } from "../vision";

const receipt = Buffer.from("test receipt bytes");
const hash = createHash("sha256").update(receipt).digest("hex");
const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => url.includes("vision.googleapis.com")
  ? Response.json({ responses: [{ fullTextAnnotation: { text: "You sent $35.00" } }] })
  : new Response(receipt));
beforeEach(() => { fetchMock.mockClear(); vi.stubGlobal("fetch", fetchMock); vi.stubEnv("VISION_OCR", "on"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("receipt image identity", () => {
  it("sends exactly the matching uploaded image to OCR", async () => {
    expect(await textoDeImagen("https://example.com/receipt", hash)).toBe("You sent $35.00");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    expect(body.requests[0].image.content).toBe(receipt.toString("base64"));
  });
  it("does not read another image that replaced the file at the same URL", async () => {
    expect(await textoDeImagen("https://example.com/receipt", "b".repeat(64))).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("retains compatibility when reading an older proof without a hash", async () => {
    expect(await textoDeImagen("https://example.com/receipt")).toBe("You sent $35.00");
  });
  it("makes no requests when OCR is disabled", async () => {
    vi.stubEnv("VISION_OCR", "off");
    expect(await textoDeImagen("https://example.com/receipt", hash)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
