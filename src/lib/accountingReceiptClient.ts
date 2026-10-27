"use client";
import { ref, uploadBytes } from "firebase/storage";
import { storage } from "./firebase/client";
import { compressImage, DOC_OPTS } from "./imageCompress";
import { isReceiptMime, MAX_RECEIPT_BYTES, parsePrivateReceipt, validReceiptUploadPath, type ReceiptKind } from "./receiptRef";

export async function uploadAccountingReceipt(file: File, token: string, kind: ReceiptKind = "receipt", id = crypto.randomUUID()) {
  if (!token) throw new Error("Inicia sesión en tu panel para adjuntar un comprobante.");
  const small = await compressImage(file, DOC_OPTS);
  if (!isReceiptMime(small.type) || !small.size || small.size >= MAX_RECEIPT_BYTES) throw new Error("Usa una foto JPG, PNG o WebP, o un PDF de menos de 10 MB.");
  const request = async (body: Record<string, unknown>) => {
    const response = await fetch("/api/admin/accounting/receipts", { method: "POST", cache: "no-store", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "No se pudo adjuntar el comprobante.");
    return result;
  };
  const prepared = await request({ action: "prepare", id, contentType: small.type, kind });
  if (!validReceiptUploadPath(kind, id, small.type, prepared.storagePath)) throw new Error("No se pudo preparar la carga.");
  const uploaded = await uploadBytes(ref(storage, prepared.storagePath), small, { contentType: small.type });
  const ready = await request({ action: "finalize", id, generation: uploaded.metadata.generation });
  const parsed = parsePrivateReceipt(ready.receiptUrl);
  if (!parsed || parsed.kind !== kind || parsed.id !== id || ready.storagePath !== prepared.storagePath) throw new Error("No se pudo verificar el archivo guardado.");
  return { id, storagePath: prepared.storagePath as string, receiptUrl: ready.receiptUrl as string };
}
