import "server-only";
import { googleVisionToken, lecturaActiva } from "./vision";
import { hasVisionError, InvoiceReadError, visionFailure } from "./invoiceReadError";
import { prepareInvoicePdf } from "./invoicePdf";

export interface TextAnnotation { text?: string; pages?: { blocks?: { paragraphs?: { words?: { symbols?: { text?: string }[]; boundingBox?: { vertices?: { x?: number; y?: number }[] } }[] }[] }[] }[] }
/** Rebuild table rows from word positions; plain OCR text often lists each column separately. */
export function invoiceText(annotation: TextAnnotation): string {
  const pages: string[] = [];
  for (const page of annotation.pages || []) {
    const sourceWords = (page.blocks || []).flatMap(b => (b.paragraphs || []).flatMap(p => p.words || []));
    const orientations = [0, 0, 0, 0];
    for (const word of sourceWords) {
      const v = word.boundingBox?.vertices;
      if (!v || v.length < 2) continue;
      const dx = (v[1].x || 0) - (v[0].x || 0), dy = (v[1].y || 0) - (v[0].y || 0);
      if (dx || dy) orientations[(Math.round(Math.atan2(dy, dx) / (Math.PI / 2)) + 4) % 4]++;
    }
    const turn = orientations.indexOf(Math.max(...orientations));
    const words = sourceWords.flatMap(w => {
      const points = w.boundingBox?.vertices, value = w.symbols?.map(s => s.text || "").join("") || "";
      if (!points?.length || !value) return [];
      const upright = points.map(p => {
        const x = p.x || 0, y = p.y || 0;
        return turn === 1 ? { x: y, y: -x } : turn === 2 ? { x: -x, y: -y } : turn === 3 ? { x: -y, y: x } : { x, y };
      });
      const ys = upright.map(p => p.y), xs = upright.map(p => p.x);
      return [{ value, x: Math.min(...xs), y: (Math.min(...ys) + Math.max(...ys)) / 2, height: Math.max(1, Math.max(...ys) - Math.min(...ys)) }];
    }).sort((a, b) => a.y - b.y || a.x - b.x);
    const rows: { y: number; height: number; words: typeof words }[] = [];
    for (const word of words) {
      let row = rows.at(-1);
      if (!row || Math.abs(row.y - word.y) > Math.min(row.height, word.height) * .55) { row = { y: word.y, height: word.height, words: [] }; rows.push(row); }
      row.words.push(word);
    }
    if (rows.length) pages.push(rows.map(r => r.words.sort((a, b) => a.x - b.x).map(w => w.value).join(" ")).join("\n"));
  }
  return (pages.join("\n") || annotation.text || "").trim();
}
export async function readInvoiceDocument(bytes: Buffer, mimeType: string): Promise<string> {
  if (!lecturaActiva()) throw new InvoiceReadError("disabled", "La lectura automática está desactivada. El original está guardado; puedes completar los datos manualmente.");
  const token = await googleVisionToken();
  if (!token) throw new InvoiceReadError("credentials", "El lector no pudo autenticarse con Google Cloud. Hay que revisar la configuración del servicio; el original está guardado.");
  const pdf = mimeType === "application/pdf";
  const prepared = pdf ? await prepareInvoicePdf(bytes) : null;
  const feature = [{ type: "DOCUMENT_TEXT_DETECTION" }];
  const request = pdf ? { inputConfig: { content: prepared!.bytes.toString("base64"), mimeType }, features: feature } : { image: { content: bytes.toString("base64") }, features: feature };
  let res: Response;
  try { res = await fetch(`https://vision.googleapis.com/v1/${pdf ? "files" : "images"}:annotate`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [request] }), signal: AbortSignal.timeout(35_000), cache: "no-store",
  }); } catch (e) {
    if (e instanceof Error && ["AbortError", "TimeoutError"].includes(e.name)) throw visionFailure({ code: 4 });
    throw new InvoiceReadError("unavailable", "No se pudo conectar con el servicio de lectura. Puedes reintentar con el mismo documento.");
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw visionFailure(body?.error, res.status);
  }
  type Page = { fullTextAnnotation?: TextAnnotation; textAnnotations?: { description?: string }[]; error?: unknown; context?: { pageNumber?: number } };
  const data = await res.json().catch(() => { throw visionFailure(null); }) as { error?: unknown; responses?: (Page & { responses?: Page[]; totalPages?: number })[] };
  if (!data || typeof data !== "object") throw visionFailure(null);
  if (hasVisionError(data.error)) throw visionFailure(data.error);
  if (!Array.isArray(data.responses)) throw visionFailure(null);
  const file = data.responses?.[0], pages = pdf ? file?.responses || [] : data.responses || [];
  if (hasVisionError(file?.error)) throw visionFailure(file?.error);
  if (!Array.isArray(pages) || !pages.length || pages.some(p => !p || typeof p !== "object")) throw visionFailure(null);
  const failedPage = pages.find(p => hasVisionError(p.error));
  if (failedPage) throw visionFailure(failedPage.error);
  if (pdf && (!file?.totalPages || file.totalPages !== prepared!.pageCount || pages.length !== file.totalPages)) throw new InvoiceReadError("pdf_incomplete", "La lectura automática admite PDF completos de hasta 5 páginas. El original completo está guardado; completa sus datos manualmente o sube una versión de hasta 5 páginas.");
  const text = pages.map(p => invoiceText(p.fullTextAnnotation || {}) || p.textAnnotations?.[0]?.description || "").join("\n").trim();
  if (!text) throw new InvoiceReadError("no_text", "El lector recibió el documento, pero no detectó texto. Prueba una foto de frente, con la factura completa y el texto enfocado.");
  return text.slice(0, 80_000);
}
