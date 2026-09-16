import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { getDownloadURL } from "firebase-admin/storage";
import { adminBucket, adminDb } from "./firebase/admin";
import { readStructuredInvoice } from "./documentInvoiceServer";
import { recallInvoiceItems } from "./invoiceMemory";
import { readInvoiceDocument } from "./invoiceOcr";
import { invoiceFailureDiagnostic, InvoiceReadError } from "./invoiceReadError";
import { blankInvoice, invoiceIdentity, invoiceWarnings, parsePurchaseInvoice, type InvoiceDraft } from "./purchaseInvoice";

export class InvoiceCaptureError extends Error { constructor(message: string, public status = 400) { super(message); } }
const hash = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");
export function invoiceUploadPath(id: unknown, path: unknown): string {
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id) || typeof path !== "string" || !new RegExp(`^expense-receipts/invoice-${id}\\.(?:jpg|jpeg|png|webp|pdf)$`).test(path)) throw new InvoiceCaptureError("Archivo de factura inválido.");
  return path;
}
export async function scanPurchaseInvoice(id: string, path: string, actorUid: string, retry = false, db = adminDb()): Promise<InvoiceDraft> {
  invoiceUploadPath(id, path);
  const ref = db.doc(`accountingInvoiceDrafts/${id}`), attempt = randomUUID();
  const reserved = await db.runTransaction(async tx => {
    const snap = await tx.get(ref), old = snap.data() as InvoiceDraft | undefined;
    if (old && old.storagePath !== path) throw new InvoiceCaptureError("El archivo no corresponde a este borrador.", 409);
    if (old && (old.status === "posted" || old.status === "dismissed" || (old.status === "review" && !retry) || (old.status === "failed" && !retry) || (old.leaseUntil || 0) > Date.now())) return { draft: old, read: false };
    const draft: InvoiceDraft = { ...(old || { id, storagePath: path, receiptUrl: "", sha256: "", createdAt: Date.now(), invoice: blankInvoice(), warnings: [] }), status: "reading", leaseUntil: Date.now() + 90_000, error: null };
    tx.set(ref, { ...draft, attempt, actorUid }); return { draft, read: true };
  });
  if (!reserved.read) return reserved.draft;
  let draft = reserved.draft;
  let stage = "storage_metadata";
  const startedAt = Date.now();
  try {
    const bucket = adminBucket(), source = bucket.file(path);
    const snapshotPath = `accounting-invoices/${id}.${path.split(".").at(-1)}`, snapshot = bucket.file(snapshotPath);
    let bytes: Buffer, mime: string;
    if (draft.sha256 && draft.receiptUrl) {
      const [meta] = await snapshot.getMetadata(); mime = meta.contentType || "";
      if (Number(meta.size) > 10 * 1024 * 1024) throw new InvoiceCaptureError("El archivo supera 10 MB.");
      stage = "read_archive";
      [bytes] = await snapshot.download();
      if (hash(bytes) !== draft.sha256) throw new InvoiceCaptureError("El original guardado cambió. Sube la factura nuevamente.");
    } else {
      const [meta] = await source.getMetadata(); mime = meta.contentType || "";
      if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(mime) || !Number(meta.size) || Number(meta.size) > 10 * 1024 * 1024) throw new InvoiceCaptureError("Usa una foto JPG, PNG o WebP, o un PDF de hasta 10 MB.");
      // Read the exact upload generation inspected above. A replacement must not
      // change the document halfway through capture.
      stage = "read_upload";
      [bytes] = await bucket.file(path, { generation: meta.generation }).download();
      if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new InvoiceCaptureError("El archivo supera el tamaño permitido.");
      const sha256 = hash(bytes);
      stage = "archive_upload";
      try {
        await snapshot.save(bytes, { resumable: false, preconditionOpts: { ifGenerationMatch: 0 }, metadata: { contentType: mime, metadata: { firebaseStorageDownloadTokens: randomUUID(), sha256 } } });
      } catch (e) {
        if (Number((e as { code?: number }).code) !== 412) throw e;
        const [existing] = await snapshot.getMetadata();
        if (existing.metadata?.sha256 !== sha256) throw new InvoiceCaptureError("El archivo cambió. Sube la factura como un documento nuevo.");
      }
      stage = "archive_url";
      draft = { ...draft, sha256, receiptUrl: await getDownloadURL(snapshot) };
      stage = "save_draft";
      const current = await db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (snap.data()?.attempt !== attempt || snap.data()?.status !== "reading") return snap.data() as InvoiceDraft;
        tx.update(ref, { sha256, receiptUrl: draft.receiptUrl }); return null;
      });
      if (current) return current;
    }
    stage = "check_duplicate";
    const duplicate = await db.doc(`accountingInvoiceKeys/${hash(`file:${draft.sha256}`)}`).get();
    if (duplicate.exists) draft = { ...draft, status: "review", duplicateKind: "file", duplicateId: duplicate.data()?.recordId, warnings: ["Este archivo ya está registrado en la contabilidad."] };
    else {
      stage = "read_document";
      const config = (await db.doc("accountingInvoiceReader/main").get()).data();
      const specialized = config?.enabled === true;
      const extraction = specialized ? await readStructuredInvoice(bytes, mime, config.processor) : { invoice: parsePurchaseInvoice(await readInvoiceDocument(bytes, mime)), notes: ["Lectura básica: el lector especializado todavía no está conectado."] };
      stage = "remember_fields";
      const remembered = await recallInvoiceItems(db, extraction.invoice);
      const invoice = remembered.invoice, identity = invoiceIdentity(invoice);
      draft = { ...draft, ...remembered, reader: specialized ? "document_ai" : "vision", reviewNotes: extraction.notes };
      stage = "check_number";
      const numberMatch = identity ? await db.doc(`accountingInvoiceKeys/${hash(`number:${identity}`)}`).get() : null;
      draft = { ...draft, invoice, status: "review", warnings: ["Comprueba proveedor, fechas e importes con el original. Las fechas numéricas se leen como mes/día/año.", ...invoiceWarnings(invoice)], duplicateKind: "number", duplicateId: numberMatch?.data()?.recordId || null };
    }
  } catch (e) {
    const diagnostic = invoiceFailureDiagnostic(e);
    // Do not log the source URL, OCR text, supplier, amounts or raw SDK errors.
    console.warn("[invoice-capture] failed", { draftId: id, stage, ...diagnostic, originalSaved: !!draft.receiptUrl, elapsedMs: Date.now() - startedAt });
    const message = e instanceof InvoiceReadError || e instanceof InvoiceCaptureError ? e.message : ["storage_metadata", "read_archive", "read_upload", "archive_upload", "archive_url"].includes(stage) ? "No se pudo acceder al archivo para preparar la lectura. Reintenta; si persiste, hay que revisar el almacenamiento del lector." : "No se pudo completar la lectura. Reintenta; el borrador se conserva.";
    draft = { ...draft, status: "failed", error: message };
  }
  if (draft.status === "review") console.info("[invoice-capture] ready", { draftId: id, itemCount: draft.invoice.items.length, hasSupplier: !!draft.invoice.supplier, hasTotal: !!draft.invoice.totalCents, duplicate: !!draft.duplicateId, elapsedMs: Date.now() - startedAt });
  return db.runTransaction(async tx => {
    const current = await tx.get(ref);
    if (current.data()?.attempt !== attempt || current.data()?.status !== "reading") return current.data() as InvoiceDraft;
    const result = { ...draft, leaseUntil: 0 }; tx.update(ref, { ...result }); return result;
  });
}
