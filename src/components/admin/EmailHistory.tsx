"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import type { EmailRow } from "@/lib/emailDelivery";
const LABEL = { queued: "Por enviar", sending: "Enviando", sent: "Enviado al proveedor", delivered: "Entrega confirmada", failed: "Falló", unknown: "Envío sin confirmar", disabled: "Desactivado", suppressed: "No enviado · baja o bloqueo" };

export default function EmailHistory({ orderId }: { orderId?: string }) {
  const { user } = useAuth();
  const [rows, setRows] = useState<EmailRow[] | null>(null), [busy, setBusy] = useState(""), [error, setError] = useState("");
  const generation = useRef(0);
  const load = useCallback(async () => {
    if (!user) return;
    const version = ++generation.current;
    try {
      const r = await fetch(`/api/admin/email-deliveries${orderId ? `?orderId=${encodeURIComponent(orderId)}` : ""}`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
      const data = await r.json(); if (!r.ok) throw new Error(data.error); if (version === generation.current) setRows(data.rows);
    } catch { if (version === generation.current) setError("No se pudo cargar el historial de correos."); }
  }, [user, orderId]);
  const invalidate = useCallback(() => { generation.current++; }, []);
  useEffect(() => { setRows(null); setError(""); void load(); return invalidate; }, [load, invalidate]);
  async function action(id: string, action: "retry" | "check") {
    if (!user || busy) return; setBusy(id); setError("");
    try { const r = await fetch("/api/admin/email-deliveries", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ id, action }) }); const data = await r.json(); if (!r.ok) setError(data.error); await load(); }
    catch { setError("No se pudo actualizar el correo."); } finally { setBusy(""); }
  }
  return <section className="card" style={{ padding: 16, marginTop: 16 }} aria-label="Historial de correos"><h3>Correos {orderId ? "del pedido" : "recientes"}</h3><p style={{ fontSize: 12 }}>“Enviado al proveedor” confirma que el servicio lo aceptó. La entrega al destinatario se muestra cuando el proveedor la confirma. Las facturas enviadas por Stripe se consultan en su factura.</p>
    <button className="btn" type="button" disabled={!!busy} onClick={() => { setError(""); void load(); }}>Actualizar historial</button>
    {error && <p role="alert">{error}</p>}{rows === null ? <p>Cargando…</p> : rows.length === 0 ? <p>No hay envíos registrados. El historial empieza con esta versión.</p> : rows.map(row => <article key={row.id} style={{ padding: "12px 0", borderBottom: "1px solid var(--line)", overflowWrap: "anywhere" }}>
      <strong>{row.subject}</strong><p style={{ fontSize: 12 }}>{row.to} · {new Date(row.createdAt).toLocaleString("es-US", { timeZone: "America/New_York" })}</p><b>{LABEL[row.status]}</b>{row.error && <p role="status">{row.error}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>{row.retryAllowed && <button type="button" className="btn" disabled={!!busy} onClick={() => void action(row.id, "retry")}>Reintentar envío</button>}{row.providerId && row.status !== "delivered" && <button type="button" className="btn" disabled={!!busy} onClick={() => void action(row.id, "check")}>Comprobar entrega</button>}</div>
    </article>)}</section>;
}
