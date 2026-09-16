import "server-only";
import { googleVisionToken, lecturaActiva } from "./vision";

export interface TextAnnotation { text?: string; pages?: { blocks?: { paragraphs?: { words?: { symbols?: { text?: string }[]; boundingBox?: { vertices?: { x?: number; y?: number }[] } }[] }[] }[] }[] }
/** Rebuild table rows from word positions; plain OCR text often lists each column separately. */
export function invoiceText(annotation: TextAnnotation): string {
  const pages: string[] = [];
  for (const page of annotation.pages || []) {
    const words = (page.blocks || []).flatMap(b => (b.paragraphs || []).flatMap(p => p.words || [])).flatMap(w => {
      const points = w.boundingBox?.vertices, value = w.symbols?.map(s => s.text || "").join("") || "";
      if (!points?.length || !value) return [];
      const ys = points.map(p => p.y || 0), xs = points.map(p => p.x || 0);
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
  if (!lecturaActiva()) throw new Error("La lectura automática está desactivada. El original está guardado; puedes completar los datos manualmente.");
  const token = await googleVisionToken();
  if (!token) throw new Error("No se pudo iniciar la lectura automática. El original está guardado.");
  const pdf = mimeType === "application/pdf";
  const feature = [{ type: "DOCUMENT_TEXT_DETECTION" }];
  const request = pdf ? { inputConfig: { content: bytes.toString("base64"), mimeType }, features: feature } : { image: { content: bytes.toString("base64") }, features: feature };
  const res = await fetch(`https://vision.googleapis.com/v1/${pdf ? "files" : "images"}:annotate`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [request] }), signal: AbortSignal.timeout(35_000), cache: "no-store",
  });
  if (!res.ok) throw new Error(res.status === 403 ? "La lectura automática necesita habilitar Google Cloud Vision en el proyecto. Puedes completar la factura manualmente mientras tanto." : "No se pudo leer el documento. Puedes reintentar o completar los datos manualmente.");
  type Page = { fullTextAnnotation?: TextAnnotation; error?: unknown; context?: { pageNumber?: number } };
  const data = await res.json() as { responses?: (Page & { responses?: Page[]; totalPages?: number })[] };
  const file = data.responses?.[0], pages = pdf ? file?.responses || [] : data.responses || [];
  if (file?.error || !pages.length || pages.some(p => p.error)) throw new Error("No se pudieron leer todas las páginas. Revisa el original o sube un archivo más claro.");
  if (pdf && (!file?.totalPages || file.totalPages > 5 || pages.length !== file.totalPages)) throw new Error("La lectura automática admite PDF de hasta 5 páginas. El original completo está guardado; completa sus datos manualmente.");
  const text = pages.map(p => invoiceText(p.fullTextAnnotation || {})).join("\n").trim();
  if (!text) throw new Error("No se encontró texto legible. Prueba con una foto más clara o completa los datos.");
  return text.slice(0, 80_000);
}
