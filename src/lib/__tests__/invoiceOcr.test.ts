import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({ token: vi.fn(), enabled: vi.fn() }));
vi.mock("../vision", () => ({ googleVisionToken: auth.token, lecturaActiva: auth.enabled }));
import { invoiceText, readInvoiceDocument } from "../invoiceOcr";
const fetchMock = vi.fn(), bytes = Buffer.from("synthetic invoice document");
const page = (text: string) => ({ fullTextAnnotation: { text } });
beforeEach(() => { vi.clearAllMocks(); auth.token.mockResolvedValue("test-token"); auth.enabled.mockReturnValue(true); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => vi.unstubAllGlobals());
describe("private invoice OCR adapter", () => {
  it("sends the captured bytes directly instead of letting the provider fetch an arbitrary URL", async () => {
    fetchMock.mockResolvedValue(Response.json({ responses: [page("Vendor: Example\nTotal $70.00")] }));
    expect(await readInvoiceDocument(bytes, "image/jpeg")).toContain("$70.00");
    const [url, init] = fetchMock.mock.calls[0]; expect(url).toBe("https://vision.googleapis.com/v1/images:annotate");
    expect(JSON.parse(init.body).requests[0]).toEqual({ image: { content: bytes.toString("base64") }, features: [{ type: "DOCUMENT_TEXT_DETECTION" }] });
  });
  it("reads every page of a supported PDF", async () => {
    fetchMock.mockResolvedValue(Response.json({ responses: [{ totalPages: 2, responses: [page("Supplier"), page("Total $70.00")] }] }));
    expect(await readInvoiceDocument(bytes, "application/pdf")).toBe("Supplier\nTotal $70.00");
    expect(fetchMock.mock.calls[0][0]).toBe("https://vision.googleapis.com/v1/files:annotate");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).requests[0].inputConfig.mimeType).toBe("application/pdf");
  });
  it.each([6, 3, undefined])("refuses a partial PDF instead of treating it as complete (%s pages)", async totalPages => {
    fetchMock.mockResolvedValue(Response.json({ responses: [{ totalPages, responses: [page("Supplier"), page("Total $1.00")] }] }));
    await expect(readInvoiceDocument(bytes, "application/pdf")).rejects.toThrow("original completo");
  });
  it.each([{ responses: [] }, { responses: [{ error: { code: 3 } }] }, { responses: [page("")] }])("reports an unreadable document without inventing values", async data => {
    fetchMock.mockResolvedValue(Response.json(data)); await expect(readInvoiceDocument(bytes, "image/png")).rejects.toThrow();
  });
  it("explains a disabled provider without dropping the saved original", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 403 })); await expect(readInvoiceDocument(bytes, "image/png")).rejects.toThrow("habilitar Google Cloud Vision");
    auth.enabled.mockReturnValue(false); await expect(readInvoiceDocument(bytes, "image/png")).rejects.toThrow("original está guardado"); expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("reconstructs invoice rows when OCR returns columns in separate blocks", () => {
    const word = (value: string, x: number, y: number) => ({ symbols: [...value].map(text => ({ text })), boundingBox: { vertices: [{ x, y }, { x: x + 40, y }, { x: x + 40, y: y + 12 }, { x, y: y + 12 }] } });
    const annotation = { text: "Butter\nFlour\n2\n3\n$19.00\n$30.00", pages: [{ blocks: [{ paragraphs: [{ words: [word("Butter", 0, 10), word("Flour", 0, 30)] }] }, { paragraphs: [{ words: [word("2", 100, 11), word("3", 100, 30)] }] }, { paragraphs: [{ words: [word("$19.00", 200, 10), word("$30.00", 200, 30)] }] }] }] };
    expect(invoiceText(annotation)).toBe("Butter 2 $19.00\nFlour 3 $30.00");
  });
});
