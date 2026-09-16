import "server-only";
import { googleVisionToken } from "./vision";
import { prepareInvoicePdf } from "./invoicePdf";
import { parseDocumentInvoice, type InvoiceDocument } from "./documentInvoice";
import { InvoiceReadError, visionFailure } from "./invoiceReadError";

export function documentProcessor(value: unknown) {
  if (typeof value !== "string" || value.length > 220) throw new InvoiceReadError("provider_response", "Indica el nombre del procesador de Document AI.");
  const match = value.trim().match(/^projects\/([a-z0-9][a-z0-9-]{3,62})\/locations\/(us|eu)\/processors\/([a-zA-Z0-9_-]{1,80})$/);
  if (!match) throw new InvoiceReadError("provider_response", "Usa projects/PROYECTO/locations/us/processors/ID (o la región eu).");
  return { name: match[0], url: `https://${match[2]}-documentai.googleapis.com/v1/${match[0]}` };
}
function documentFailure(error: unknown, status = 0) {
  const result = visionFailure(error, status);
  if (status === 404) return new InvoiceReadError("provider_response", "No se encontró el procesador. Comprueba su proyecto, región e identificador.", 404);
  result.message = result.message.replace(/Google Cloud Vision/g, "Document AI");
  return result;
}
async function callProcessor(resource: string, body?: unknown) {
  const processor = documentProcessor(resource), token = await googleVisionToken();
  if (!token) throw new InvoiceReadError("credentials", "No se pudo autenticar el lector especializado. Revisa la cuenta de servicio.");
  let response: Response;
  try {
    response = await fetch(`${processor.url}${body ? ":process" : ""}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(body ? 45_000 : 10_000), cache: "no-store", redirect: "error" });
  } catch (e) { throw documentFailure({ code: e instanceof Error && ["TimeoutError", "AbortError"].includes(e.name) ? 4 : 14 }); }
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.error) throw documentFailure(data?.error, response.status);
  if (!data || typeof data !== "object") throw documentFailure(null);
  return data;
}
export async function verifyInvoiceProcessor(resource: string) {
  const data = await callProcessor(resource);
  if (data.type !== "INVOICE_PROCESSOR" || data.state !== "ENABLED") throw new InvoiceReadError("provider_response", "Selecciona un procesador Invoice Parser habilitado en Google Cloud.");
  return documentProcessor(resource).name;
}
export async function readStructuredInvoice(bytes: Buffer, mimeType: string, resource: string) {
  let pageCount = 1, content = bytes, mime = mimeType;
  if (mime === "application/pdf") { const prepared = await prepareInvoicePdf(bytes); content = prepared.bytes; pageCount = prepared.pageCount; }
  else if (mime === "image/webp") { const sharp = (await import("sharp")).default; content = await sharp(bytes).png().toBuffer(); mime = "image/png"; }
  const data = await callProcessor(resource, { rawDocument: { content: content.toString("base64"), mimeType: mime }, fieldMask: "entities,pages.pageNumber,error" });
  const doc = data.document as InvoiceDocument | undefined;
  if (!doc || doc.error?.code || !Array.isArray(doc.pages) || doc.pages.length !== pageCount) throw new InvoiceReadError("pdf_incomplete", "La lectura especializada no devolvió todas las páginas. Revisa el original completo.");
  try { return parseDocumentInvoice(doc); }
  catch { throw new InvoiceReadError("provider_response", "El lector no devolvió campos de factura válidos. El original se conserva para revisar o reintentar."); }
}
