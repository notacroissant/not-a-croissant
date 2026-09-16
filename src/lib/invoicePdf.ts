import { PDFDocument, PDFName, PDFNumber } from "pdf-lib";
import { InvoiceReadError, visionFailure } from "./invoiceReadError";

/** Prepare an OCR-only copy. The archived bytes and their hash stay untouched. */
export async function prepareInvoicePdf(bytes: Buffer): Promise<{ bytes: Buffer; pageCount: number }> {
  let doc: PDFDocument;
  try { doc = await PDFDocument.load(bytes, { updateMetadata: false }); }
  catch { throw visionFailure({ code: 3 }); }
  const pages = doc.getPages();
  if (!pages.length || pages.length > 5) throw new InvoiceReadError("pdf_incomplete", "La lectura automática admite PDF completos de hasta 5 páginas. El original completo está guardado; puedes completar sus datos manualmente.");
  let changed = false;
  for (const page of pages) {
    const unit = page.node.lookupMaybe(PDFName.of("UserUnit"), PDFNumber)?.asNumber() ?? 1;
    const { width, height } = page.getSize();
    if (![width, height, unit].every(n => Number.isFinite(n) && n > 0)) throw visionFailure({ code: 3 });
    // Phone exports can treat every photo pixel as a PDF point (poster-sized
    // pages). Bound the physical page, without resampling the embedded image.
    if (Math.max(width, height) * unit <= 1008) continue;
    const factor = 842 / Math.max(width, height);
    const boxes = [page.getMediaBox(), page.getCropBox(), page.getBleedBox(), page.getTrimBox(), page.getArtBox()];
    page.scale(factor, factor);
    const setters = [page.setMediaBox, page.setCropBox, page.setBleedBox, page.setTrimBox, page.setArtBox];
    boxes.forEach((b, i) => setters[i].call(page, b.x * factor, b.y * factor, b.width * factor, b.height * factor));
    page.node.set(PDFName.of("UserUnit"), PDFNumber.of(1));
    changed = true;
  }
  return { bytes: changed ? Buffer.from(await doc.save({ useObjectStreams: false })) : bytes, pageCount: pages.length };
}
