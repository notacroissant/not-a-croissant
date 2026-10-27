import "server-only";
import { createHash, randomUUID } from "node:crypto";
import type { Firestore, Transaction } from "firebase-admin/firestore";
import { adminBucket, adminDb } from "./firebase/admin";
import { isReceiptMime, MAX_RECEIPT_BYTES, parsePrivateReceipt, RECEIPT_MIME_EXT, validReceiptId, validReceiptUploadPath, type ReceiptKind, type ReceiptMime } from "./receiptRef";

export class AccountingReceiptError extends Error { constructor(message: string, public status = 400) { super(message); } }
export interface ReceiptManifest {
  id: string; kind: ReceiptKind; status: "uploading" | "capturing" | "ready";
  createdBy: string; createdAt: number; expiresAt: number; sourcePath: string; contentType: ReceiptMime;
  sourceGeneration?: string; snapshotPath?: string; generation?: string; sha256?: string; size?: number;
}
const validGeneration = (value: unknown): value is string => typeof value === "string" && /^[1-9][0-9]{0,29}$/.test(value);
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const documentPath = (id: string) => `accountingReceipts/${id}`;
const reference = (kind: ReceiptKind, id: string) => `nac-${kind}:${id}`;
const archivePath = (m: Pick<ReceiptManifest, "id" | "kind" | "contentType">) => `${m.kind === "invoice" ? "accounting-invoices" : "accounting-receipts"}/${m.id}.${RECEIPT_MIME_EXT[m.contentType]}`;
function fail(message: string, status = 400): never { throw new AccountingReceiptError(message, status); }

export function receiptBytesMatch(bytes: Buffer, mime: ReceiptMime): boolean {
  if (!bytes.length || bytes.length >= MAX_RECEIPT_BYTES) return false;
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (mime === "image/webp") return bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  return bytes.length >= 8 && /^%PDF-[12]\.[0-9]/.test(bytes.toString("ascii", 0, 8));
}
export function validReadyReceipt(value: ReceiptManifest | undefined, id: string, kind: ReceiptKind): value is ReceiptManifest & { snapshotPath: string; generation: string; sha256: string; size: number } {
  return !!value && value.id === id && value.kind === kind && value.status === "ready" && isReceiptMime(value.contentType)
    && validReceiptUploadPath(kind, id, value.contentType, value.sourcePath) && validGeneration(value.sourceGeneration)
    && value.snapshotPath === archivePath(value) && validGeneration(value.generation)
    && typeof value.sha256 === "string" && /^[a-f0-9]{64}$/.test(value.sha256)
    && Number.isSafeInteger(value.size) && value.size! > 0 && value.size! < MAX_RECEIPT_BYTES;
}
export async function prepareAccountingReceipt(id: unknown, mime: unknown, kind: unknown, actorUid: string, db = adminDb()) {
  if (!validReceiptId(id) || !isReceiptMime(mime) || (kind !== "receipt" && kind !== "invoice")) fail("Archivo de comprobante inválido.");
  const receiptKind = kind;
  const newManifest: ReceiptManifest = { id, kind: receiptKind, status: "uploading", createdBy: actorUid, createdAt: Date.now(), expiresAt: Date.now() + 30 * 60_000,
    sourcePath: `expense-receipts/${receiptKind === "invoice" ? `invoice-${id}` : `receipt-${id}-${randomUUID()}`}.${RECEIPT_MIME_EXT[mime]}`, contentType: mime };
  const manifest = await db.runTransaction(async (tx) => {
    const ref = db.doc(documentPath(id)), old = (await tx.get(ref)).data() as ReceiptManifest | undefined;
    if (old) {
      if (old.createdBy !== actorUid) fail("Este archivo pertenece a otra carga.", 403);
      if (old.kind !== receiptKind || old.contentType !== mime || (old.status !== "ready" && old.expiresAt <= Date.now())) fail("La carga caducó o cambió. Selecciona el archivo de nuevo.", 409);
      return old;
    }
    tx.create(ref, newManifest); return newManifest;
  });
  return { id, storagePath: manifest.sourcePath };
}
export async function finalizeAccountingReceipt(id: unknown, generation: unknown, actorUid: string, db = adminDb()) {
  if (!validReceiptId(id) || !validGeneration(generation)) fail("Carga de comprobante inválida.");
  const manifest = await db.runTransaction(async (tx) => {
    const ref = db.doc(documentPath(id)), m = (await tx.get(ref)).data() as ReceiptManifest | undefined;
    if (!m || m.createdBy !== actorUid) fail("No tienes acceso a esta carga.", 403);
    if (!isReceiptMime(m.contentType) || !["receipt", "invoice"].includes(m.kind)
      || m.id !== id || !validReceiptUploadPath(m.kind, id, m.contentType, m.sourcePath)) fail("Carga inválida.");
    if (m.sourceGeneration && m.sourceGeneration !== generation) fail("El archivo cambió. Inicia una carga nueva.", 409);
    if (m.status === "ready") {
      if (!validReadyReceipt(m, id, m.kind)) fail("El archivo guardado no está disponible.", 409);
      return m;
    }
    if (m.expiresAt <= Date.now()) fail("La carga caducó. Selecciona el archivo de nuevo.", 409);
    tx.update(ref, { status: "capturing", sourceGeneration: generation });
    return { ...m, status: "capturing" as const, sourceGeneration: generation };
  });
  if (manifest.status === "ready") return { receiptUrl: reference(manifest.kind, id), storagePath: manifest.sourcePath };
  try {
  const bucket = adminBucket(), source = bucket.file(manifest.sourcePath, { generation });
  const [meta] = await source.getMetadata();
  const expectedSize = Number(meta.size);
  if (String(meta.generation) !== generation || meta.contentType !== manifest.contentType || meta.contentEncoding
    || !Number.isSafeInteger(expectedSize) || expectedSize <= 0 || expectedSize >= MAX_RECEIPT_BYTES) fail("El documento debe ser una foto JPG, PNG o WebP, o un PDF de menos de 10 MB.");
  const [bytes] = await source.download({ end: MAX_RECEIPT_BYTES, decompress: false, validation: false });
  if (bytes.length !== expectedSize || !receiptBytesMatch(bytes, manifest.contentType)) fail("El contenido no coincide con el tipo de archivo. Selecciona una foto o un PDF válido.");
  const digest = sha(bytes), snapshotPath = archivePath(manifest), snapshot = bucket.file(snapshotPath);
  try {
    await snapshot.save(bytes, { resumable: false, preconditionOpts: { ifGenerationMatch: 0 }, metadata: {
      contentType: manifest.contentType, cacheControl: "private, no-store", metadata: { sha256: digest, receiptId: id, kind: manifest.kind },
    } });
  } catch (error) { if (Number((error as { code?: number }).code) !== 412) throw error; }
  const [archived] = await snapshot.getMetadata();
  if (!validGeneration(String(archived.generation)) || archived.contentType !== manifest.contentType || Number(archived.size) !== bytes.length
    || archived.metadata?.sha256 !== digest || archived.metadata?.receiptId !== id || archived.metadata?.kind !== manifest.kind
    || archived.metadata?.firebaseStorageDownloadTokens || archived.contentEncoding) fail("El original archivado no coincide. Inicia una carga nueva.", 409);
  await db.runTransaction(async (tx) => {
    const ref = db.doc(documentPath(id)), current = (await tx.get(ref)).data() as ReceiptManifest | undefined;
    if (!current || current.createdBy !== actorUid || current.sourceGeneration !== generation) fail("La carga cambió. Vuelve a intentarlo.", 409);
    if (current.status === "ready" && current.sha256 !== digest) fail("El original guardado cambió.", 409);
    tx.update(ref, { status: "ready", snapshotPath, generation: String(archived.generation), sha256: digest, size: bytes.length });
  });
  // Delete only the staged generation already archived, never a replacement.
  try { await source.delete({ ifGenerationMatch: generation }); } catch { /* A retry still uses the immutable archive. */ }
  return { receiptUrl: reference(manifest.kind, id), storagePath: manifest.sourcePath };
  } catch (error) {
    // A concurrent identical finalize may have committed and deleted staging.
    const current = (await db.doc(documentPath(id)).get()).data() as ReceiptManifest | undefined;
    if (validReadyReceipt(current, id, manifest.kind) && current.createdBy === actorUid && current.sourceGeneration === generation) return { receiptUrl: reference(current.kind, id), storagePath: current.sourcePath };
    throw error;
  }
}
export async function assertPrivateReceipt(tx: Transaction, db: Firestore, value: string, actorUid: string): Promise<void> {
  const parsed = parsePrivateReceipt(value);
  if (!parsed || parsed.kind !== "receipt") fail("Sube el comprobante desde la aplicación.");
  const m = (await tx.get(db.doc(documentPath(parsed.id)))).data() as ReceiptManifest | undefined;
  if (!validReadyReceipt(m, parsed.id, "receipt") || m.createdBy !== actorUid) fail("El comprobante no está listo o no pertenece a esta carga.", 403);
}
export async function assertPrivateInvoiceReceipt(tx: Transaction, db: Firestore, value: string, draft: { id: string; originalDraftId?: string; receiptUrl: string; sha256: string }): Promise<void> {
  const parsed = parsePrivateReceipt(value);
  // Historical URLs are server-owned fields on an existing invoice draft.
  if (!parsed) {
    if (!value.startsWith("https://")) fail("El comprobante de la factura no es válido.", 409);
    return;
  }
  const originalId = draft.originalDraftId || draft.id;
  if (parsed.kind !== "invoice" || parsed.id !== originalId || draft.receiptUrl !== value) fail("El comprobante no corresponde a esta factura.", 409);
  const m = (await tx.get(db.doc(documentPath(parsed.id)))).data() as ReceiptManifest | undefined;
  if (!validReadyReceipt(m, parsed.id, "invoice") || m.sha256 !== draft.sha256) fail("El original de la factura no está disponible.", 409);
}
export async function readyInvoiceReceipt(id: string, path: string, actorUid: string, db = adminDb(), tx?: Transaction) {
  const ref = db.doc(documentPath(id));
  const m = (await (tx ? tx.get(ref) : ref.get())).data() as ReceiptManifest | undefined;
  if (!validReadyReceipt(m, id, "invoice") || m.createdBy !== actorUid || m.sourcePath !== path) fail("Completa la carga privada de la factura antes de leerla.", 403);
  return m;
}
export async function readPrivateReceipt(kind: unknown, id: unknown, db = adminDb()) {
  if (!validReceiptId(id) || (kind !== "receipt" && kind !== "invoice")) fail("Comprobante inválido.", 404);
  const m = (await db.doc(documentPath(id)).get()).data() as ReceiptManifest | undefined;
  if (!validReadyReceipt(m, id, kind)) fail("Comprobante no disponible.", 404);
  const [bytes] = await adminBucket().file(m.snapshotPath, { generation: m.generation }).download({ end: MAX_RECEIPT_BYTES, decompress: false, validation: false });
  if (bytes.length !== m.size || sha(bytes) !== m.sha256 || !receiptBytesMatch(bytes, m.contentType)) fail("No se pudo verificar el original del comprobante.", 409);
  return { bytes, contentType: m.contentType, filename: `comprobante-${id}.${RECEIPT_MIME_EXT[m.contentType]}` };
}
