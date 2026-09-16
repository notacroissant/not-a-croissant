import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({ token: vi.fn() }));
vi.mock("../vision", () => ({ googleVisionToken: auth.token }));
import { documentProcessor, readStructuredInvoice, verifyInvoiceProcessor } from "../documentInvoiceServer";
const fetchMock = vi.fn(), processor = "projects/example-project/locations/us/processors/abc123";
beforeEach(() => { vi.clearAllMocks(); auth.token.mockResolvedValue("test-token"); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());
describe("Document AI private adapter", () => {
  it("sends bytes to a fixed regional endpoint without URLs or provider fallback", async () => {
    fetchMock.mockResolvedValue(Response.json({ document: { pages: [{}], entities: [] } }));
    await readStructuredInvoice(Buffer.from("synthetic"), "image/png", processor);
    const [url, req] = fetchMock.mock.calls[0];
    expect(url).toBe("https://us-documentai.googleapis.com/v1/" + processor + ":process");
    expect(JSON.parse(req.body).rawDocument).toEqual({ content: Buffer.from("synthetic").toString("base64"), mimeType: "image/png" });
    expect(req.redirect).toBe("error"); expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it.each(["https://attacker.test", "projects/example/locations/us/processors/../secrets", "projects/example/locations/other/processors/123"])("rejects arbitrary endpoints: %s", value => {
    expect(() => documentProcessor(value)).toThrow();
  });
  it("verifies processor type and state before activation", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ type: "OCR_PROCESSOR", state: "ENABLED" }));
    await expect(verifyInvoiceProcessor(processor)).rejects.toThrow("Invoice Parser");
    fetchMock.mockResolvedValueOnce(Response.json({ type: "INVOICE_PROCESSOR", state: "ENABLED" }));
    expect(await verifyInvoiceProcessor(processor)).toBe(processor);
    expect(fetchMock.mock.calls[1][1].method).toBe("GET");
  });
  it("preserves safe permission failures and never retries through another provider", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: { code: 403, message: "PRIVATE DATA" } }, { status: 403 }));
    await expect(readStructuredInvoice(Buffer.from("private"), "image/png", processor)).rejects.toMatchObject({ code: "permission" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("refuses missing pages and missing credentials", async () => {
    fetchMock.mockResolvedValue(Response.json({ document: { pages: [], entities: [] } }));
    await expect(readStructuredInvoice(Buffer.from("image"), "image/png", processor)).rejects.toThrow("todas las páginas");
    auth.token.mockResolvedValue(null);
    await expect(verifyInvoiceProcessor(processor)).rejects.toMatchObject({ code: "credentials" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
