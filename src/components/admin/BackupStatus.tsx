"use client";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
type Recovery = { state: string; createdAt: number | null; accountCount: number | null; fileCount: number | null; error: string | null; retentionWarning: string | null; stale: boolean; mfaRecoveryCount: number | null; lastIdentityRestoreAt?: number | null; restoredAccounts?: { createdAt: number; count: number } | null };
type Alerts = { lastTestAt: number | null; recipientCount: number; acceptedCount: number; deliveredCount: number; failedCount: number };
type Status = { state: string; lastSuccessAt: number | null; lastVerifiedAt: number | null; documentCount: number | null; error: string | null; stale: boolean; lastRestoreVerifiedAt: number | null; restoredBackup: { createdAt: number; sha256: string; documentCount: number } | null; recovery?: Recovery };
export default function BackupStatus({ compact = false }: { compact?: boolean }) {
  const { user } = useAuth();
  const [data, setData] = useState<Status | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [alerts, setAlerts] = useState<Alerts | null>(null), [testing, setTesting] = useState(false);
  const load = useCallback(async () => {
    if (!user) return;
    try { const r = await fetch("/api/admin/backups", { headers: { Authorization: `Bearer ${await user.getIdToken()}` } }); if (!r.ok) throw new Error(); setData(await r.json()); }
    catch { setError("No se pudo comprobar el estado de las copias."); }
  }, [user]);
  useEffect(() => { void load(); }, [load]);
  const loadAlerts = useCallback(async (send = false) => {
    if (!user) return;
    const r = await fetch("/api/admin/operations-check", { method: send ? "POST" : "GET", headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
    if (!r.ok) throw new Error("No se pudo comprobar el aviso. Revisa los destinatarios y vuelve a intentarlo más tarde.");
    setAlerts(await r.json());
  }, [user]);
  useEffect(() => { if (!compact) void loadAlerts().catch(() => setError("No se pudo consultar el estado de los avisos. Actualiza para volver a comprobarlo.")); }, [compact, loadAlerts]);
  if (compact) return (data?.state === "error" || data?.stale || data?.recovery?.state === "error" || data?.recovery?.stale || data?.recovery?.retentionWarning || error) ? <p role="status">{error || "La copia de seguridad necesita revisión."} <a href="/app/admin?s=negocio#copias">Ver copias →</a></p> : null;
  return <section id="copias" className="card" style={{ padding: 18, marginTop: 16 }}><h3>Copias de seguridad y avisos</h3><h4>Base de datos</h4><p>{data ? data.state === "running" ? "Copia en curso…" : data.state === "error" ? "La última copia falló." : data.stale ? "Falta una copia reciente comprobada." : "Copia guardada y archivo comprobado." : "Comprobando…"}</p>
    {data?.lastSuccessAt && <p>Última copia: {new Date(data.lastSuccessAt).toLocaleString("es-US", { timeZone: "America/New_York" })} · {data.documentCount} documentos</p>}
    {data?.lastRestoreVerifiedAt && data.restoredBackup && <p>Última prueba de restauración: {new Date(data.lastRestoreVerifiedAt).toLocaleString("es-US", { timeZone: "America/New_York" })} · {data.restoredBackup.documentCount} documentos de la copia del {new Date(data.restoredBackup.createdAt).toLocaleString("es-US", { timeZone: "America/New_York" })}.</p>}
    <h4>Cuentas y archivos</h4>
    <p>{data?.recovery?.state === "running" ? "Copia en curso…" : data?.recovery?.state === "ok" && !data.recovery.stale ? "Cuentas y archivos guardados y comprobados." : "Falta un respaldo reciente de cuentas y archivos comprobado."}</p>
    {data?.recovery?.createdAt && <p>Última copia: {new Date(data.recovery.createdAt).toLocaleString("es-US", { timeZone: "America/New_York" })} · {data.recovery.accountCount} cuentas · {data.recovery.fileCount} archivos.</p>}
    {data?.recovery?.lastIdentityRestoreAt && data.recovery.restoredAccounts && <p>Prueba aislada de recuperación de cuentas: {new Date(data.recovery.lastIdentityRestoreAt).toLocaleString("es-US", { timeZone: "America/New_York" })} · {data.recovery.restoredAccounts.count} identidades de la copia del {new Date(data.recovery.restoredAccounts.createdAt).toLocaleString("es-US", { timeZone: "America/New_York" })}.</p>}
    <p style={{ fontSize: 12 }}>Copias diarias privadas, conservadas 30 días. Los archivos sin cambios se reutilizan. Se comprueba el contenido guardado; la prueba de restauración de la base de datos se realiza por separado.</p>
    <p style={{ fontSize: 12 }}>El respaldo de cuentas conserva identidades y proveedores de acceso. Tras una restauración, quien usa contraseña debe restablecerla. Las cuentas con doble verificación quedan bloqueadas hasta verificar al titular y recuperar esa protección.</p>
    {(data?.recovery?.error || data?.recovery?.retentionWarning) && <p role="alert">{data.recovery.error || data.recovery.retentionWarning}</p>}
    {(error || data?.error) && <p role="alert">{error || data?.error}</p>}
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="button" className="btn" disabled={busy || testing} onClick={() => { setError(""); void load(); void loadAlerts().catch(() => setError("No se pudo actualizar el estado del aviso.")); }}>Actualizar estado</button><button type="button" className="btn btn-primary" disabled={busy || !user} onClick={async () => { if (!user) return; setBusy(true); setError(""); try { const r = await fetch("/api/admin/backups", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}` } }); const d = await r.json(); if (!r.ok && !d.state) throw new Error(d.error); setData(d); } catch { setError("No se pudo completar la copia. Actualiza el estado para comprobar si sigue en curso."); } finally { setBusy(false); } }}>{busy ? "Creando y comprobando…" : "Crear y comprobar copia"}</button></div>
    <h4>Avisos operativos</h4>
    <p style={{ fontSize: 12 }}>La prueba llega a los destinatarios internos configurados en Correos. Un envío aceptado por el proveedor no confirma todavía su entrega.</p>
    {alerts?.lastTestAt ? <p role="status">Última prueba: {new Date(alerts.lastTestAt).toLocaleString("es-US", { timeZone: "America/New_York" })}. {alerts.deliveredCount} entregados · {alerts.acceptedCount} aceptados de {alerts.recipientCount} · {alerts.failedCount} fallidos o desactivados.</p> : <p>{alerts ? "No hay una prueba de avisos registrada." : "Estado de los avisos pendiente de comprobar."}</p>}
    <button type="button" className="btn" disabled={testing || !user} onClick={async () => { setTesting(true); setError(""); try { await loadAlerts(true); } catch (e) { setError(e instanceof Error ? e.message : "No se pudo comprobar el aviso."); } finally { setTesting(false); } }}>{testing ? "Comprobando aviso…" : "Enviar aviso de prueba"}</button>
  </section>;
}

