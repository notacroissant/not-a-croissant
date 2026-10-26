"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { ACTIVITY_WINDOW, FUNNEL_SOURCE_LABELS, SHOPPING_LABELS, type ShoppingActivityReport } from "@/lib/funnel";
import styles from "./ShoppingActivity.module.css";

export default function ShoppingActivity({ onOrders, onPayments }: { onOrders: () => void; onPayments: () => void }) {
  const { getToken } = useAuth();
  const [report, setReport] = useState<ShoppingActivityReport | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    const controller = new AbortController();
    let busy = false;
    async function load() {
      if (busy || document.visibilityState === "hidden") return;
      busy = true;
      try {
        const token = await getToken();
        if (!token) throw new Error("Inicia sesión para ver la actividad.");
        const response = await fetch("/api/admin/analytics/activity", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]) });
        if (!response.ok) throw new Error("No pudimos actualizar la actividad. Reintenta.");
        const next: ShoppingActivityReport = await response.json();
        if (!controller.signal.aborted) { setReport(next); setError(""); setClock(Date.now()); }
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Actividad no disponible.");
      } finally { busy = false; }
    }
    void load();
    const timer = setInterval(() => { setClock(Date.now()); void load(); }, 15_000);
    const visible = () => { if (document.visibilityState === "visible") { setClock(Date.now()); void load(); } };
    document.addEventListener("visibilitychange", visible);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, [getToken, refresh]);
  const stale = !!report && clock - report.generatedAt > 45_000;
  const sessions = report?.sessions.filter(row => clock - row.seenAt < ACTIVITY_WINDOW) ?? [];
  return <section className={`card ${styles.panel}`} aria-label="Actividad de la tienda">
    <div className={styles.header}><div><h2>Actividad de la tienda</h2><p>Interacciones de los últimos 5 minutos · actualización cada 15 segundos.</p></div>
      <button type="button" className="btn" onClick={() => setRefresh(n => n + 1)}>Actualizar</button></div>
    {error || stale ? <p role="alert">{error || "La actividad no está actualizada. Reintenta."} {report && "La última lectura puede estar desactualizada."}</p>
      : !report ? <p role="status">Cargando actividad…</p>
      : <>
        <strong>{sessions.length} sesiones con actividad reciente{report.limited ? " (lista parcial)" : ""}</strong>
        {!sessions.length ? <p>No hay actividad reciente registrada. Puede haber visitas sin analítica aceptada.</p> : <ul className={styles.sessions}>
          {sessions.map(row => <li key={row.id}><div><strong>Visitante · {row.id.slice(0, 8)}</strong><span>{SHOPPING_LABELS[row.step]}</span></div>
            <div><span>{row.device === "mobile" ? "Móvil" : "Ordenador"} · {FUNNEL_SOURCE_LABELS[row.source]}</span><span>{clock - row.seenAt < 60_000 ? "Actividad hace menos de 1 min" : `Última actividad hace ${Math.floor((clock - row.seenAt) / 60_000)} min`}</span></div></li>)}
        </ul>}
        <small>Última lectura: {new Date(report.generatedAt).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "America/New_York" })} · Nueva York</small>
      </>}
    <details className={styles.note}><summary>Cómo interpretar esta actividad</summary>
      <p>Antes de enviar el pedido, cada sesión aparece como visitante anónimo. Solo se muestra actividad con analítica aceptada; no es un recuento de todas las personas conectadas.</p>
      <p>Abrir el pago no confirma un cobro. Los pedidos enviados, sus clientes y su estado se consultan en Pedidos, aunque no hayan aceptado analítica.</p>
    </details>
    <div className={styles.actions}><button type="button" className="btn" onClick={onOrders}>Ver pedidos recibidos</button><button type="button" className="btn" onClick={onPayments}>Revisar cobros</button></div>
  </section>;
}
