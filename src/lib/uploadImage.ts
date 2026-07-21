"use client";

import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "@/lib/firebase/client";

/** Upload an image to Storage at `path` and return its download URL. */
export async function uploadImage(path: string, file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Subí una imagen (foto o captura).");
  if (file.size > 5 * 1024 * 1024) throw new Error("La imagen es muy grande (máx. 5 MB).");
  const snap = await uploadBytes(storageRef(storage, path), file, { contentType: file.type });
  return getDownloadURL(snap.ref);
}
