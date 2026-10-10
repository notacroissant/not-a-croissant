"use client";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
type Status = { state: string; lastSuccessAt: number | null; lastVerifiedAt: number | null; documentCount: number | null; error: string | null; stale: boolean; lastRestoreVerifiedAt: number | null; restoredBackup: { createdAt: number; sha256: string; documentCount: number } | null };
export default function BackupStatus({ compact = false }: { compact?: boolean }) {
  const { user } = useAuth();
  const [data, setData] = useState<Status | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!user) return;
    try { const r = await fetch("/api/admin/backups", { headers: { Authorization: `Bearer ${await user.getIdToken()}` } }); if (!r.ok) throw new Error(); setData(await r.json()); }
    catch { setError("No se pudo comprobar el estado de las copias."); }
  }, [user]);
  useEffect(() => { void load(); }, [load]);
  if (compact) return (data?.state === "error" || data?.stale || error) ? <p role="status">{error || "La copia de seguridad necesita revisión."} <a href="/app/admin?s=negocio#copias">Ver copias →</a></p> : null;
  return <section id="copias" className="card" style={{ padding: 18, marginTop: 16 }}><h3>Copias de seguridad</h3><p>{data ? data.state === "running" ? "Copia en curso…" : data.state === "error" ? "La última copia falló." : data.stale ? "Falta una copia reciente comprobada." : "Copia guardada y archivo comprobado." : "Comprobando…"}</p>
    {data?.lastSuccessAt && <p>Última copia: {new Date(data.lastSuccessAt).toLocaleString("es-US", { timeZone: "America/New_York" })} · {data.documentCount} documentos</p>}
    {data?.lastRestoreVerifiedAt && data.restoredBackup && <p>Última prueba de restauración: {new Date(data.lastRestoreVerifiedAt).toLocaleString("es-US", { timeZone: "America/New_York" })} · {data.restoredBackup.documentCount} documentos de la copia del {new Date(data.restoredBackup.createdAt).toLocaleString("es-US", { timeZone: "America/New_York" })}.</p>}
    <p style={{ fontSize: 12 }}>Incluye los documentos del negocio y sus subcolecciones. Se conserva 30 días y se comprueba el archivo después de guardarlo. Las cuentas de acceso de Firebase y los archivos de imágenes requieren su propio respaldo. La restauración de prueba se ejecuta por separado en un entorno aislado.</p>
    {(error || data?.error) && <p role="alert">{error || data?.error}</p>}
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="button" className="btn" disabled={busy} onClick={() => { setError(""); void load(); }}>Actualizar estado</button><button type="button" className="btn btn-primary" disabled={busy || !user} onClick={async () => { if (!user) return; setBusy(true); setError(""); try { const r = await fetch("/api/admin/backups", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}` } }); const d = await r.json(); if (!r.ok && !d.state) throw new Error(d.error); setData(d); } catch { setError("No se pudo completar la copia. Actualiza el estado para comprobar si sigue en curso."); } finally { setBusy(false); } }}>{busy ? "Creando y comprobando…" : "Crear y comprobar copia"}</button></div>
  </section>;
}
