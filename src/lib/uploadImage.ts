"use client";

import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "@/lib/firebase/client";
import { compressImage, DOC_OPTS, PHOTO_OPTS } from "@/lib/imageCompress";

/** Backstops that should now be unreachable: the browser shrinks the file first.
 *  They stay as the last line of defence, matching the Storage rules. */
const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_RECEIPT = 10 * 1024 * 1024;

const TOO_BIG = "No pudimos achicar esta imagen lo suficiente. Prueba con otra foto.";

/** Upload an image to Storage at `path` and return its download URL. */
export async function uploadImage(path: string, file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Sube una imagen (foto o captura).");
  // Phone photos are 4–12 MB straight out of the camera; shrink before uploading
  // so the shop stays fast and the owner never has to think about file sizes.
  const small = await compressImage(file, PHOTO_OPTS);
  if (small.size > MAX_IMAGE) throw new Error(TOO_BIG);
  const snap = await uploadBytes(storageRef(storage, path), small, { contentType: small.type });
  return getDownloadURL(snap.ref);
}

/** Upload a receipt/invoice (image or PDF) to Storage and return its URL. */
export async function uploadReceipt(path: string, file: File): Promise<string> {
  const ok = file.type.startsWith("image/") || file.type === "application/pdf";
  if (!ok) throw new Error("Sube una imagen o un PDF.");
  // Invoices are documents: DOC_OPTS keeps them legible. PDFs pass through untouched.
  const small = await compressImage(file, DOC_OPTS);
  if (small.size > MAX_RECEIPT) throw new Error("El archivo es muy grande (máx. 10 MB).");
  const snap = await uploadBytes(storageRef(storage, path), small, { contentType: small.type });
  return getDownloadURL(snap.ref);
}

/** Invoice capture reads via the admin API. Client Storage reads remain denied. */
export async function uploadInvoice(id: string, file: File): Promise<string> {
  const small = await compressImage(file, DOC_OPTS);
  const ext = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" } as Record<string, string>)[small.type];
  if (!ext) throw new Error("Usa una foto JPG, PNG o WebP, o un PDF.");
  if (!small.size || small.size >= MAX_RECEIPT) throw new Error("El documento debe ocupar menos de 10 MB.");
  const path = `expense-receipts/invoice-${id}.${ext}`;
  await uploadBytes(storageRef(storage, path), small, { contentType: small.type });
  return path;
}
