"use client";
import { useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/context/AuthContext";
import { parsePrivateReceipt, safeLegacyReceiptUrl } from "@/lib/receiptRef";
import styles from "./accounting.module.css";

export default function ReceiptLink({ url, children }: { url?: string | null; children?: ReactNode }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const lock = useRef(false);
  if (!url) return null;
  const parsed = parsePrivateReceipt(url), legacy = safeLegacyReceiptUrl(url);
  if (!parsed) return legacy
    ? <a href={legacy} target="_blank" rel="noopener noreferrer">{children || "Ver comprobante"}</a>
    : <span>Comprobante no disponible</span>;
  return <span>
    <button type="button" className={styles.link} disabled={busy} onClick={async () => {
      if (lock.current) return;
      if (!user) { setError("Inicia sesión para descargar el comprobante."); return; }
      lock.current = true; setBusy(true); setError("");
      try {
        const response = await fetch(`/api/admin/accounting/receipts?kind=${parsed.kind}&id=${parsed.id}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` }, cache: "no-store" });
        if (!response.ok) throw new Error("No se pudo descargar el comprobante. Actualiza la página e inténtalo otra vez.");
        const blob = await response.blob();
        const objectUrl = URL.createObjectURL(blob), link = document.createElement("a");
        const extension = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" } as Record<string, string>)[blob.type];
        if (!extension) { URL.revokeObjectURL(objectUrl); throw new Error("El formato del comprobante no es válido."); }
        link.href = objectUrl; link.download = `comprobante-${parsed.id}.${extension}`;
        document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      } catch (caught) { setError(caught instanceof Error ? caught.message : "No se pudo descargar el comprobante."); }
      finally { lock.current = false; setBusy(false); }
    }}>{busy ? "Descargando…" : children || "Descargar comprobante"}</button>
    {error && <small role="alert">{error}</small>}
  </span>;
}
