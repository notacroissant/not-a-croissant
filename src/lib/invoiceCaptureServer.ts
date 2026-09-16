import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { getDownloadURL } from "firebase-admin/storage";
import { adminBucket, adminDb } from "./firebase/admin";
import { readInvoiceDocument } from "./invoiceOcr";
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
    if (old && (old.status === "posted" || old.status === "dismissed" || old.status === "review" || (old.status === "failed" && !retry) || (old.leaseUntil || 0) > Date.now())) return { draft: old, read: false };
    const draft: InvoiceDraft = { ...(old || { id, storagePath: path, receiptUrl: "", sha256: "", createdAt: Date.now(), invoice: blankInvoice(), warnings: [] }), status: "reading", leaseUntil: Date.now() + 90_000, error: null };
    tx.set(ref, { ...draft, attempt, actorUid }); return { draft, read: true };
  });
  if (!reserved.read) return reserved.draft;
  let draft = reserved.draft;
  try {
    const bucket = adminBucket(), source = bucket.file(path);
    const snapshotPath = `accounting-invoices/${id}.${path.split(".").at(-1)}`, snapshot = bucket.file(snapshotPath);
    let bytes: Buffer, mime: string;
    if (draft.sha256 && draft.receiptUrl) {
      const [meta] = await snapshot.getMetadata(); mime = meta.contentType || "";
      if (Number(meta.size) > 10 * 1024 * 1024) throw new InvoiceCaptureError("El archivo supera 10 MB.");
      [bytes] = await snapshot.download();
      if (hash(bytes) !== draft.sha256) throw new InvoiceCaptureError("El original guardado cambió. Sube la factura nuevamente.");
    } else {
      const [meta] = await source.getMetadata(); mime = meta.contentType || "";
      if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(mime) || !Number(meta.size) || Number(meta.size) > 10 * 1024 * 1024) throw new InvoiceCaptureError("Usa una foto JPG, PNG o WebP, o un PDF de hasta 10 MB.");
      // Read the exact upload generation inspected above. A replacement must not
      // change the document halfway through capture.
      [bytes] = await bucket.file(path, { generation: meta.generation }).download();
      if (!bytes.length || bytes.length > 10 * 1024 * 1024) throw new InvoiceCaptureError("El archivo supera el tamaño permitido.");
      const sha256 = hash(bytes);
      try {
        await snapshot.save(bytes, { resumable: false, preconditionOpts: { ifGenerationMatch: 0 }, metadata: { contentType: mime, metadata: { firebaseStorageDownloadTokens: randomUUID(), sha256 } } });
      } catch (e) {
        if (Number((e as { code?: number }).code) !== 412) throw e;
        const [existing] = await snapshot.getMetadata();
        if (existing.metadata?.sha256 !== sha256) throw new InvoiceCaptureError("El archivo cambió. Sube la factura como un documento nuevo.");
      }
      draft = { ...draft, sha256, receiptUrl: await getDownloadURL(snapshot) };
      const current = await db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (snap.data()?.attempt !== attempt || snap.data()?.status !== "reading") return snap.data() as InvoiceDraft;
        tx.update(ref, { sha256, receiptUrl: draft.receiptUrl }); return null;
      });
      if (current) return current;
    }
    const duplicate = await db.doc(`accountingInvoiceKeys/${hash(`file:${draft.sha256}`)}`).get();
    if (duplicate.exists) draft = { ...draft, status: "review", duplicateKind: "file", duplicateId: duplicate.data()?.recordId, warnings: ["Este archivo ya está registrado en la contabilidad."] };
    else {
      const text = await readInvoiceDocument(bytes, mime), invoice = parsePurchaseInvoice(text), identity = invoiceIdentity(invoice);
      const numberMatch = identity ? await db.doc(`accountingInvoiceKeys/${hash(`number:${identity}`)}`).get() : null;
      draft = { ...draft, invoice, status: "review", warnings: ["Comprueba proveedor, fechas e importes con el original. Las fechas numéricas se leen como mes/día/año.", ...invoiceWarnings(invoice)], duplicateKind: "number", duplicateId: numberMatch?.data()?.recordId || null };
    }
  } catch (e) {
    draft = { ...draft, status: "failed", error: e instanceof InvoiceCaptureError ? e.message : e instanceof Error && (e.message.startsWith("La lectura") || e.message.startsWith("No se") || e.message.startsWith("El original")) ? e.message : "No se pudo completar la lectura. Reintenta; el borrador se conserva." };
  }
  return db.runTransaction(async tx => {
    const current = await tx.get(ref);
    if (current.data()?.attempt !== attempt || current.data()?.status !== "reading") return current.data() as InvoiceDraft;
    const result = { ...draft, leaseUntil: 0 }; tx.update(ref, { ...result }); return result;
  });
}
