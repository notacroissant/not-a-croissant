"use client";

import { useEffect, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { useAuth } from "@/context/AuthContext";

interface RequestRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  product: string;
  date: string;
  fulfillment: string;
  notes: string;
  status: string;
  createdAt: number;
}
const stringOf = (v: unknown) => typeof v === "string" ? v : "";

export default function PreorderInbox({ visible, expanded, onCountChange, onNewOrder, onOrders }: {
  visible: boolean;
  expanded: boolean;
  onCountChange: (count: number) => void;
  onNewOrder: () => void;
  onOrders?: () => void;
}) {
  const { user, isAdmin, getToken } = useAuth();
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [resolved, setResolved] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !isAdmin) {
      setRows([]);
      onCountChange(0);
      return;
    }
    setReady(false);
    // Query the active states rather than the latest N submissions: an older
    // unanswered request must never disappear behind newer ones.
    return onSnapshot(query(collection(db, "preorders"), where("status", "in", ["new", "contacted"])), (snap) => {
      const next = snap.docs.map((doc) => {
        const d = doc.data();
        const createdAt = typeof d.createdAt === "number" ? d.createdAt
          : typeof d.createdAt?.toMillis === "function" ? d.createdAt.toMillis() : 0;
        return {
          id: doc.id, createdAt,
          name: stringOf(d.name), email: stringOf(d.email), phone: stringOf(d.phone),
          product: stringOf(d.product), date: stringOf(d.date), fulfillment: stringOf(d.fulfillment),
          notes: stringOf(d.notes), status: stringOf(d.status),
        };
      }).sort((a, b) => a.createdAt - b.createdAt);
      setRows(next);
      onCountChange(next.length);
      setReady(true);
      setError("");
    }, () => {
      setReady(true);
      setError("No pudimos cargar las solicitudes de la web.");
    });
  }, [user, isAdmin, onCountChange, retry]);

  async function changeStatus(id: string, status: string) {
    if (busy) return;
    setBusy(id);
    setError("");
    try {
      const token = await getToken();
      if (!token) throw new Error("Tu sesión venció. Vuelve a iniciar sesión.");
      const response = await fetch("/api/admin/preorders", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id, status }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "No se pudo actualizar la solicitud.");
      setResolved(status === "resolved" ? id : null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo actualizar la solicitud.");
    } finally {
      setBusy(null);
    }
  }

  if (!isAdmin || !visible) return null;
  return (
    <section className="card" aria-label="Solicitudes recibidas en la web" style={{ padding: 16, flex: "none" }}>
      {expanded ? <div><strong>{ready ? `${rows.length} por atender` : "Cargando solicitudes…"}</strong><p style={{ margin: "5px 0 0", fontSize: 13 }}>Consultas del formulario de la portada. Las compras de la tienda aparecen en Pedidos.</p></div> : <>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={expanded || open}
        style={{ width: "100%", background: "none", border: 0, color: "var(--ink)", textAlign: "left", cursor: "pointer", padding: 0 }}>
        <strong>Consultas del formulario{ready ? ` · ${rows.length} por atender` : " · cargando…"}</strong>
        <span style={{ display: "block", marginTop: 5, fontSize: 13, color: "var(--text-muted)" }}>
          Consultas del formulario de la portada. Las compras de la tienda aparecen en Pedidos.
        </span>
      </button>
      </>}
      {onOrders && <button type="button" className="btn" style={{ marginTop: 12 }} onClick={onOrders}>Ver pedidos de la tienda</button>}
      {error && <div role="alert" style={{ marginTop: 12, color: "var(--terracotta)" }}>
        {error} <button type="button" className="btn" onClick={() => setRetry((n) => n + 1)}>Reintentar</button>
      </div>}
      {resolved && <div role="status" style={{ marginTop: 12, fontSize: 13 }}>
        Solicitud marcada como resuelta.{" "}
        <button type="button" disabled={!!busy} className="btn" onClick={() => changeStatus(resolved, "new")}>Deshacer</button>
      </div>}
      {(expanded || open) && ready && (
        <div style={{ display: "grid", gap: 12, marginTop: 14 }}>
          {!rows.length && !error && <p style={{ margin: 0, fontSize: 13 }}>No hay solicitudes pendientes.</p>}
          {rows.map((row) => (
            <article key={row.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 12, overflowWrap: "anywhere" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                <strong>{row.name || "Sin nombre"}</strong>
                <span style={{ fontSize: 12 }}>{row.status === "contacted" ? "Contactado" : "Nuevo"}</span>
              </div>
              <p style={{ margin: "8px 0", fontSize: 14 }}>{row.product}</p>
              <p style={{ margin: "6px 0", fontSize: 13 }}>
                Fecha solicitada: {row.date || "Por coordinar"} · {row.fulfillment === "delivery" ? "Entrega" : "Retiro"}
              </p>
              {row.notes && <p style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>{row.notes}</p>}
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12, fontSize: 13, margin: "10px 0" }}>
                {row.email && <a href={`mailto:${encodeURIComponent(row.email)}`}>{row.email}</a>}
                {row.phone && <a href={`tel:${row.phone.replace(/[^+0-9]/g, "")}`}>{row.phone}</a>}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                <button className="btn" type="button" disabled={!!busy}
                  onClick={() => changeStatus(row.id, row.status === "contacted" ? "new" : "contacted")}>
                  {busy === row.id ? "Guardando…" : row.status === "contacted" ? "Volver a pendiente" : "Marcar contactado"}
                </button>
                <button className="btn" type="button" disabled={!!busy} onClick={onNewOrder}>Cargar pedido acordado</button>
                <button className="btn" type="button" disabled={!!busy} onClick={() => changeStatus(row.id, "resolved")}>Marcar resuelta</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
