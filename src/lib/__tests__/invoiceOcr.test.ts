import { PDFDocument } from "pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => ({ token: vi.fn(), enabled: vi.fn() }));
vi.mock("../vision", () => ({ googleVisionToken: auth.token, lecturaActiva: auth.enabled }));
import { invoiceText, readInvoiceDocument } from "../invoiceOcr";
import { invoiceFailureDiagnostic, visionFailure } from "../invoiceReadError";
const fetchMock = vi.fn(), bytes = Buffer.from("synthetic invoice document");
let pdfBytes: Buffer;
const page = (text: string) => ({ fullTextAnnotation: { text } });
beforeEach(async () => { const doc = await PDFDocument.create(); doc.addPage(); doc.addPage(); pdfBytes = Buffer.from(await doc.save()); vi.clearAllMocks(); auth.token.mockResolvedValue("test-token"); auth.enabled.mockReturnValue(true); vi.stubGlobal("fetch", fetchMock); });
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
    expect(await readInvoiceDocument(pdfBytes, "application/pdf")).toBe("Supplier\nTotal $70.00");
    expect(fetchMock.mock.calls[0][0]).toBe("https://vision.googleapis.com/v1/files:annotate");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).requests[0].inputConfig.mimeType).toBe("application/pdf");
  });
  it.each([6, 3, undefined])("refuses a partial PDF instead of treating it as complete (%s pages)", async totalPages => {
    fetchMock.mockResolvedValue(Response.json({ responses: [{ totalPages, responses: [page("Supplier"), page("Total $1.00")] }] }));
    await expect(readInvoiceDocument(pdfBytes, "application/pdf")).rejects.toThrow("original completo");
  });
  it.each([{ responses: [] }, { responses: [{ error: { code: 3 } }] }, { responses: [page("")] }])("reports an unreadable document without inventing values", async data => {
    fetchMock.mockResolvedValue(Response.json(data)); await expect(readInvoiceDocument(bytes, "image/png")).rejects.toThrow();
  });
  it("explains a disabled provider without dropping the saved original", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: { code: 403, details: [{ reason: "SERVICE_DISABLED" }] } }, { status: 403 })); await expect(readInvoiceDocument(bytes, "image/png")).rejects.toThrow("habilitar Google Cloud Vision");
    auth.enabled.mockReturnValue(false); await expect(readInvoiceDocument(bytes, "image/png")).rejects.toThrow("original está guardado"); expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it.each([
    [7, "permission"], [16, "credentials"], [8, "quota"], [4, "timeout"], [14, "unavailable"], [13, "unavailable"], [3, "invalid_file"],
  ])("preserves the actual provider failure inside a successful HTTP response (%s)", async (code, expected) => {
    fetchMock.mockResolvedValue(Response.json({ responses: [{ error: { code, message: "PRIVATE invoice contents https://example.com/?token=SECRET" } }] }));
    await expect(readInvoiceDocument(bytes, "image/png")).rejects.toMatchObject({ code: expected, providerStatus: code });
    const failure = visionFailure({ code, message: "PRIVATE invoice contents https://example.com/?token=SECRET" });
    expect(failure.message).not.toMatch(/PRIVATE|SECRET|example.com|texto enfocado/);
    expect(JSON.stringify(invoiceFailureDiagnostic(failure))).not.toMatch(/PRIVATE|SECRET|example.com/);
  });
  it("reports PDF file and page errors before asking for a clearer photo", async () => {
    const error = { code: 7, details: [{ reason: "SERVICE_DISABLED" }] };
    fetchMock.mockResolvedValueOnce(Response.json({ responses: [{ error }] })).mockResolvedValueOnce(Response.json({ responses: [{ totalPages: 1, responses: [{ error }] }] }));
    for (let i = 0; i < 2; i++) await expect(readInvoiceDocument(pdfBytes, "application/pdf")).rejects.toMatchObject({ code: "service_disabled" });
  });
  it("distinguishes missing permissions, billing and quota from a disabled API", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 403 }));
    await expect(readInvoiceDocument(bytes, "image/jpeg")).rejects.toMatchObject({ code: "permission" });
    expect(visionFailure({ code: 403, details: [{ reason: "BILLING_DISABLED" }] }).code).toBe("billing_disabled");
    expect(visionFailure({ code: 403, details: [{ reason: "QUOTA_EXCEEDED" }] }).code).toBe("quota");
  });
  it.each([{}, { code: 0 }])("accepts successful status metadata and the alternate text annotation (%j)", async error => {
    fetchMock.mockResolvedValue(Response.json({ responses: [{ error, textAnnotations: [{ description: "Vendor: Example\nTotal $70.00" }] }] }));
    expect(await readInvoiceDocument(bytes, "image/jpeg")).toContain("$70.00");
  });
  it.each([null, { responses: null }, { responses: [null] }, { responses: {} }])("treats malformed responses as service failures (%j)", async data => {
    fetchMock.mockResolvedValue(Response.json(data));
    await expect(readInvoiceDocument(bytes, "image/jpeg")).rejects.toMatchObject({ code: "provider_response" });
  });
  it("asks for a clearer image only when a successful response contains no text", async () => {
    fetchMock.mockResolvedValue(Response.json({ responses: [{}] }));
    await expect(readInvoiceDocument(bytes, "image/jpeg")).rejects.toMatchObject({ code: "no_text" });
  });
  it("identifies authentication and network failures without blaming image quality", async () => {
    auth.token.mockResolvedValueOnce(null);
    await expect(readInvoiceDocument(bytes, "image/jpeg")).rejects.toMatchObject({ code: "credentials" });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRejectedValueOnce(new DOMException("private request URL", "TimeoutError")).mockRejectedValueOnce(new Error("secret network details"));
    await expect(readInvoiceDocument(bytes, "image/jpeg")).rejects.toMatchObject({ code: "timeout" });
    await expect(readInvoiceDocument(bytes, "image/jpeg")).rejects.toMatchObject({ code: "unavailable" });
  });
  it("keeps raw SDK errors and unknown provider reasons out of diagnostics", () => {
    expect(invoiceFailureDiagnostic(Object.assign(new Error("secret invoice URL"), { code: "PRIVATE" }))).toEqual({ code: "unexpected", providerStatus: 0, providerReason: "" });
    expect(invoiceFailureDiagnostic({ code: 403 })).toEqual({ code: "unexpected", providerStatus: 403, providerReason: "" });
    expect(invoiceFailureDiagnostic({ code: "CONTENT_DOWNLOAD_MISMATCH" }).code).toBe("CONTENT_DOWNLOAD_MISMATCH");
    expect(invoiceFailureDiagnostic(visionFailure({ code: 7, details: [{ reason: "PRIVATE" }] })).providerReason).toBe("");
  });
  it("reconstructs invoice rows when OCR returns columns in separate blocks", () => {
    const word = (value: string, x: number, y: number) => ({ symbols: [...value].map(text => ({ text })), boundingBox: { vertices: [{ x, y }, { x: x + 40, y }, { x: x + 40, y: y + 12 }, { x, y: y + 12 }] } });
    const annotation = { text: "Butter\nFlour\n2\n3\n$19.00\n$30.00", pages: [{ blocks: [{ paragraphs: [{ words: [word("Butter", 0, 10), word("Flour", 0, 30)] }] }, { paragraphs: [{ words: [word("2", 100, 11), word("3", 100, 30)] }] }, { paragraphs: [{ words: [word("$19.00", 200, 10), word("$30.00", 200, 30)] }] }] }] };
    expect(invoiceText(annotation)).toBe("Butter 2 $19.00\nFlour 3 $30.00");
  });
  it.each([90, 180, 270])("keeps descriptions, quantities and amounts on the same row when rotated %s degrees", angle => {
    const radians = angle * Math.PI / 180;
    const word = (text: string, x: number, y: number) => ({ symbols: [...text].map(text => ({ text })), boundingBox: { vertices: [[x, y], [x + 40, y], [x + 40, y + 12], [x, y + 12]].map(([x, y]) => ({ x: Math.round(500 + x * Math.cos(radians) - y * Math.sin(radians)), y: Math.round(500 + x * Math.sin(radians) + y * Math.cos(radians)) })) } });
    const words = [word("Flour", 0, 10), word("Butter", 0, 40), word("1", 100, 10), word("2", 100, 40), word("$20.00", 200, 10), word("$40.00", 200, 40)];
    expect(invoiceText({ pages: [{ blocks: [{ paragraphs: [{ words }] }] }] })).toBe("Flour 1 $20.00\nButter 2 $40.00");
  });
  it("sends a bounded copy of an oversized PDF while retaining the original", async () => {
    const doc = await PDFDocument.create(); doc.addPage([2130, 2656]).drawText("SYNTHETIC");
    const original = Buffer.from(await doc.save());
    fetchMock.mockResolvedValue(Response.json({ responses: [{ totalPages: 1, responses: [page("Total $29.00")] }] }));
    expect(await readInvoiceDocument(original, "application/pdf")).toBe("Total $29.00");
    const sent = JSON.parse(fetchMock.mock.calls[0][1].body).requests[0].inputConfig.content;
    expect((await PDFDocument.load(Buffer.from(sent, "base64"))).getPage(0).getHeight()).toBeCloseTo(842);
    expect((await PDFDocument.load(original)).getPage(0).getHeight()).toBe(2656);
  });
});
