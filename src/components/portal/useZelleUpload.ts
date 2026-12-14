"use client";

import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { compressImage, DOC_OPTS } from "@/lib/imageCompress";
import { receiptImageHash } from "@/lib/receiptHash";
import { requestZelleUploadGrant } from "@/lib/zelleUploadGrant";
import { useI18n } from "@/context/I18nContext";
import { customerErrorMessage } from "@/lib/i18n/customerError";

/**
 * Shared Zelle receipt upload: validates the image, stores it under
 * a separate version in `zelle-proofs/{uid}/{orderId}--{uuid}/`, then records the URL via the
 * server (orders are Admin-SDK-write-only). Used by checkout and "Mis pedidos".
 *
 * The uid is in the PATH on purpose: it's what lets the Storage rules tell whose
 * receipt this is. With the old flat `zelle-proofs/{orderId}/` layout, anyone
 * signed in who knew an order id could read a stranger's proof or overwrite it.
 */
export function useZelleUpload() {
  const { getToken } = useAuth();
  const { locale } = useI18n();
  const failure = (message: unknown) => new Error(customerErrorMessage(message, locale,
    locale === "en" ? "We couldn't upload your receipt. Please try again." : "No se pudo subir el comprobante. Intenta de nuevo."));

  return async function upload(orderId: string, file: File): Promise<void> {
    if (!file.type.startsWith("image/")) throw failure("Sube una imagen (foto o captura).");
    const token = await getToken();
    if (!token) throw failure("Sesión expirada, inicia sesión de nuevo.");

    // A receipt photographed with a phone is easily over the 5 MB the rules
    // allow — and a customer who can't upload their proof can't pay. Shrink it
    // first, with DOC_OPTS so the amount and the date stay readable.
    const small = await compressImage(file, DOC_OPTS).catch(() => { throw failure("Sube una imagen (foto o captura)."); });
    if (small.size > 5 * 1024 * 1024) {
      throw failure("No pudimos achicar esta imagen lo suficiente. Prueba con otra foto.");
    }

    const ext = small.type === "image/jpeg" ? "jpg" : small.type === "image/png" ? "png" : small.type === "image/webp" ? "webp" : null;
    if (!ext) throw failure("Necesitamos un comprobante JPG, PNG o WebP.");
    let url: string;
    try {
      const uploadPath = await requestZelleUploadGrant(orderId, token, ext);
      const snap = await uploadBytes(storageRef(storage, uploadPath), small, {
        contentType: small.type,
      });
      url = await getDownloadURL(snap.ref);
    } catch (e) {
      throw failure(storageErrorMessage(e));
    }

    const res = await fetch("/api/orders/zelle-proof", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId, url, sha256: await receiptImageHash(small) }),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw failure(d.error || "No se pudo registrar el comprobante.");
    }
  };
}

/** Turn a Firebase Storage error into a clear, actionable message. */
function storageErrorMessage(e: unknown): string {
  const code = (e as { code?: string })?.code || "";
  switch (code) {
    case "storage/unauthorized":
      return "No se pudo guardar el comprobante. Actualiza el pedido e intenta de nuevo; si continúa, escríbenos.";
    case "storage/unauthenticated":
      return "Sesión expirada. Inicia sesión de nuevo e intenta otra vez.";
    case "storage/retry-limit-exceeded":
    case "storage/unknown":
      return "No se pudo subir el comprobante. Revisa tu conexión e intenta de nuevo.";
    case "storage/quota-exceeded":
      return "El almacenamiento está lleno. Avísanos por favor.";
    default:
      return "No se pudo subir el comprobante. Intenta de nuevo.";
  }
}

