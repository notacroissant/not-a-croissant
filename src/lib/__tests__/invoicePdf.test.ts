import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFNumber, degrees } from "pdf-lib";
import { prepareInvoicePdf } from "../invoicePdf";

describe("PDF preparation for invoice OCR", () => {
  it("bounds phone-exported pages while retaining pages, rotation, crop boxes and original bytes", async () => {
    const doc = await PDFDocument.create();
    const first = doc.addPage([2130, 2656]); first.drawText("SYNTHETIC INVOICE"); first.setRotation(degrees(90)); first.setCropBox(10, 20, 2100, 2600);
    doc.addPage([612, 792]).drawText("SECOND PAGE");
    const original = Buffer.from(await doc.save()), snapshot = Buffer.from(original);
    const result = await prepareInvoicePdf(original), out = await PDFDocument.load(result.bytes), factor = 842 / 2656;
    expect(original.equals(snapshot)).toBe(true); expect(result.pageCount).toBe(2); expect(out.getPageCount()).toBe(2);
    expect(out.getPage(0).getHeight()).toBeCloseTo(842); expect(out.getPage(0).getWidth()).toBeCloseTo(2130 * factor);
    expect(out.getPage(0).getRotation().angle).toBe(90);
    expect(out.getPage(0).getCropBox().x).toBeCloseTo(10 * factor); expect(out.getPage(0).getCropBox().height).toBeCloseTo(2600 * factor);
    expect(out.getPage(1).getSize()).toEqual({ width: 612, height: 792 });
  });
  it("leaves ordinary PDFs byte-for-byte unchanged", async () => {
    const doc = await PDFDocument.create(); doc.addPage([612, 792]); const bytes = Buffer.from(await doc.save());
    expect((await prepareInvoicePdf(bytes)).bytes).toBe(bytes);
  });
  it("accounts for physical UserUnit scaling", async () => {
    const doc = await PDFDocument.create(), page = doc.addPage([612, 792]); page.node.set(PDFName.of("UserUnit"), PDFNumber.of(10));
    const result = await prepareInvoicePdf(Buffer.from(await doc.save())), out = await PDFDocument.load(result.bytes);
    expect(out.getPage(0).getHeight()).toBeCloseTo(842);
    expect(out.getPage(0).node.lookup(PDFName.of("UserUnit"), PDFNumber).asNumber()).toBe(1);
  });
  it("rejects invalid or over-limit files without returning a partial invoice", async () => {
    await expect(prepareInvoicePdf(Buffer.from("not a PDF"))).rejects.toMatchObject({ code: "invalid_file" });
    const doc = await PDFDocument.create(); for (let i = 0; i < 6; i++) doc.addPage();
    await expect(prepareInvoicePdf(Buffer.from(await doc.save()))).rejects.toMatchObject({ code: "pdf_incomplete" });
  });
});
