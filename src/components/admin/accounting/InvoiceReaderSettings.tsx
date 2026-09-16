"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import styles from "./accounting.module.css";

export default function InvoiceReaderSettings() {
  const { user } = useAuth();
  const [config, setConfig] = useState<{ enabled: boolean; processor: string; projectId: string; serviceAccount: string } | null>(null);
  const [processor, setProcessor] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/admin/accounting/invoice-reader", { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
        const data = await res.json(); if (!res.ok) throw new Error(data.error || "No se pudo consultar el lector.");
        if (!cancelled) { setConfig(data); setProcessor(data.processor); }
      } catch (e) { if (!cancelled) setError(e instanceof Error ? e.message : "No se pudo consultar el lector."); }
    })();
    return () => { cancelled = true; };
  }, [user]);
  async function save(enabled: boolean) {
    if (!user || busy) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/admin/accounting/invoice-reader", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" }, body: JSON.stringify({ processor: processor.trim(), enabled }) });
      const data = await res.json(); if (!res.ok) throw new Error(data.error || "No se pudo conectar el lector.");
      setConfig(c => c ? { ...c, ...data } : c); setProcessor(data.processor);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo conectar el lector."); }
    finally { setBusy(false); }
  }
  return <details className={styles.details}><summary>Lectura especializada · {config ? config.enabled ? "Conectada" : "Pendiente de conectar" : "Consultar"}</summary>
    <p>Document AI separa proveedor, fechas, productos, cantidades e importes. Revisa los datos antes de registrar la compra.</p>
    {error && <p role="alert" className={styles.warning}>{error}</p>}
    {config && <>
      <p className={styles.caption}>Cada lectura o relectura de un archivo de hasta 5 páginas cuesta USD 0.10 en Google Cloud, además de otros servicios que utilices. <a href="https://cloud.google.com/products/document-ai/pricing" target="_blank" rel="noopener noreferrer">Consultar tarifa</a>.</p>
      <ol><li>En <a href={`https://console.cloud.google.com/ai/document-ai/processors?project=${encodeURIComponent(config.projectId)}`} target="_blank" rel="noopener noreferrer">Google Cloud</a>, activa la facturación y la API de Document AI. Crea un procesador Invoice Parser en us o eu.</li>
        <li>Da a esta cuenta de servicio el rol Document AI Viewer sobre ese procesador: <code style={{ overflowWrap: "anywhere" }}>{config.serviceAccount || "Cuenta de servicio del servidor sin configurar"}</code>. Este rol permite consultar y procesar documentos.</li>
        <li>Copia el nombre completo del procesador. No necesitas subir claves privadas.</li></ol>
      <label>Nombre del procesador<input value={processor} disabled={busy} maxLength={220} placeholder="projects/PROYECTO/locations/us/processors/ID" onChange={e => setProcessor(e.target.value)} /></label>
      <button type="button" className="btn" disabled={busy || !processor.trim()} onClick={() => void save(true)}>{busy ? "Comprobando…" : "Comprobar y conectar"}</button>
      {config.enabled && <><p role="status">Procesador conectado. La siguiente lectura usará Document AI.</p><button type="button" className={styles.link} disabled={busy} onClick={() => void save(false)}>Volver a la lectura básica</button></>}
    </>}
  </details>;
}
