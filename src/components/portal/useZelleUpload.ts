"use client";

import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";

/**
 * Shared Zelle receipt upload: validates the image, stores it under
 * `zelle-proofs/{uid}/{orderId}/`, then records the URL on the order via the
 * server (orders are Admin-SDK-write-only). Used by checkout and "Mis pedidos".
 *
 * The uid is in the PATH on purpose: it's what lets the Storage rules tell whose
 * receipt this is. With the old flat `zelle-proofs/{orderId}/` layout, anyone
 * signed in who knew an order id could read a stranger's proof or overwrite it.
 */
export function useZelleUpload() {
  const { user, getToken } = useAuth();

  return async function upload(orderId: string, file: File): Promise<void> {
    if (!file.type.startsWith("image/")) throw new Error("Subí una imagen (foto o captura).");
    if (file.size > 5 * 1024 * 1024) throw new Error("La imagen es muy grande (máx. 5 MB).");
    const token = await getToken();
    if (!token || !user) throw new Error("Sesión expirada, iniciá sesión de nuevo.");

    const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    let url: string;
    try {
      const snap = await uploadBytes(storageRef(storage, `zelle-proofs/${user.uid}/${orderId}/comprobante.${ext}`), file, {
        contentType: file.type,
      });
      url = await getDownloadURL(snap.ref);
    } catch (e) {
      throw new Error(storageErrorMessage(e));
    }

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

/** Turn a Firebase Storage error into a clear, actionable message. */
function storageErrorMessage(e: unknown): string {
  const code = (e as { code?: string })?.code || "";
  switch (code) {
    case "storage/unauthorized":
      return "No se pudo subir: revisá las reglas de Storage (deploy pendiente).";
    case "storage/unauthenticated":
      return "Sesión expirada. Iniciá sesión de nuevo e intentá otra vez.";
    case "storage/retry-limit-exceeded":
    case "storage/unknown":
      return "No se pudo subir el comprobante. Revisá tu conexión o que Firebase Storage esté activo, e intentá de nuevo.";
    case "storage/quota-exceeded":
      return "El almacenamiento está lleno. Avisanos por favor.";
    default:
      return code
        ? `No se pudo subir el comprobante (${code}).`
        : "No se pudo subir el comprobante. Intentá de nuevo.";
  }
}
