"use client";

import { ref as storageRef, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";
import { compressImage, DOC_OPTS } from "@/lib/imageCompress";
import { receiptImageHash } from "@/lib/receiptHash";
import { requestZelleUploadGrant } from "@/lib/zelleUploadGrant";

/**
 * Adjuntar el comprobante de un Zelle desde el panel.
 *
 * El del cliente (useZelleUpload) no vale aquí: manda el URL a una ruta que
 * exige que el pedido sea SUYO, y un pedido cargado a mano no es de nadie.
 *
 * El archivo va a una versión nueva dentro de `zelle-proofs/{uid del obrador}/`, bajo la cuenta de
 * quien lo sube y no bajo la del cliente. No es capricho: las reglas de Storage
 * dejan escribir sólo dentro de la carpeta de uno mismo, así que cualquier otra
 * ruta exigiría publicar reglas nuevas — y una tienda que ya está cobrando no
 * debería quedarse esperando un despliegue de reglas para poder guardar un
 * comprobante. La imagen se ve igual desde cualquier lado porque el enlace de
 * descarga lleva su propia llave.
 */
export function useZelleProofAdmin() {
  const { getToken } = useAuth();

  /** Sube la imagen y la deja anotada en el pedido. */
  async function adjuntar(orderId: string, file: File): Promise<void> {
    if (!file.type.startsWith("image/")) throw new Error("Sube una imagen (foto o captura).");
    const token = await getToken();
    if (!token) throw new Error("Sesión expirada, inicia sesión de nuevo.");

    // Una captura de pantalla de un teléfono pasa de los 5 MB que dejan las
    // reglas con facilidad. DOC_OPTS achica sin que se pierdan el importe ni la
    // fecha, que es lo único que hay que poder leer.
    const small = await compressImage(file, DOC_OPTS);
    if (small.size > 5 * 1024 * 1024) {
      throw new Error("No pudimos achicar esta imagen lo suficiente. Prueba con otra foto.");
    }

    const ext = small.type === "image/jpeg" ? "jpg" : small.type === "image/png" ? "png" : small.type === "image/webp" ? "webp" : null;
    if (!ext) throw new Error("Necesitamos un comprobante JPG, PNG o WebP.");
    let url: string;
    try {
      const snap = await uploadBytes(
        storageRef(storage, await requestZelleUploadGrant(orderId, token, ext)),
        small,
        { contentType: small.type }
      );
      url = await getDownloadURL(snap.ref);
    } catch (e) {
      const code = (e as { code?: string })?.code || "";
      throw new Error(
        code === "storage/unauthorized"
          ? "No se pudo subir: revisa las reglas de Storage."
          : code
            ? `No se pudo subir el comprobante (${code}).`
            : "No se pudo subir el comprobante. Intenta de nuevo.",
        { cause: e }
      );
    }

    await guardar(orderId, url, token, await receiptImageHash(small));
  }

  /** Quita el comprobante de un pedido. */
  async function quitar(orderId: string): Promise<void> {
    const token = await getToken();
    if (!token) throw new Error("Sesión expirada, inicia sesión de nuevo.");
    await guardar(orderId, null, token);
  }

  /**
   * Volver a leer el comprobante que ya está guardado.
   *
   * Devuelve el motivo por el que no se pudo leer, o null. La lectura corre una
   * sola vez, al adjuntar: un comprobante guardado mientras Cloud Vision estaba
   * sin activar se quedaba sin leer para siempre.
   */
  async function revisar(orderId: string): Promise<string | null> {
    const token = await getToken();
    if (!token) throw new Error("Sesión expirada, inicia sesión de nuevo.");
    const res = await fetch("/api/admin/orders/zelle-proof", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ orderId, revisar: true }),
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(d.error || "No se pudo revisar el comprobante.");
    return d.error ?? null;
  }

  return { adjuntar, quitar, revisar };
}

async function guardar(orderId: string, url: string | null, token: string, sha256: string | null = null): Promise<void> {
  const res = await fetch("/api/admin/orders/zelle-proof", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ orderId, url, sha256 }),
  });
  if (!res.ok) {
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(d.error || "No se pudo guardar el comprobante.");
  }
}
