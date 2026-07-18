"use client";

import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";

/**
 * Shared Zelle receipt upload: validates the image, stores it under
 * `zelle-proofs/{orderId}/`, then records the URL on the order via the server
 * (orders are Admin-SDK-write-only). Used by checkout and "Mis pedidos".
 */
export function useZelleUpload() {
  const { getToken } = useAuth();

  return async function upload(orderId: string, file: File): Promise<void> {
    if (!file.type.startsWith("image/")) throw new Error("Subí una imagen (foto o captura).");
    if (file.size > 5 * 1024 * 1024) throw new Error("La imagen es muy grande (máx. 5 MB).");
    const token = await getToken();
    if (!token) throw new Error("Sesión expirada, iniciá sesión de nuevo.");
    const ext = file.name.split(".").pop() || "jpg";
    const snap = await uploadBytes(storageRef(storage, `zelle-proofs/${orderId}/comprobante.${ext}`), file, {
      contentType: file.type,
    });
    const url = await getDownloadURL(snap.ref);
    const res = await fetch("/api/orders/zelle-proof", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId, url }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw new Error(d.error || "No se pudo registrar el comprobante.");
    }
  };
}
