"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { FUNNEL_STAGES, type FunnelReport, type FunnelSource } from "@/lib/funnel";

const LABELS = ["Visitas a la tienda", "Con productos en carrito", "Checkout abierto", "Pedido creado", "Pago confirmado"];
const SOURCES: Record<FunnelSource, string> = { direct: "Directo / sin referencia", instagram: "Instagram", google: "Google", facebook: "Facebook", tiktok: "TikTok", email: "Email", qr: "QR", partner: "Socios", other: "Otros" };
const percent = (part: number, total: number) => total ? `${(100 * part / total).toLocaleString("es", { maximumFractionDigits: 1 })}%` : "—";

export default function ConversionFunnel() {
  const { getToken } = useAuth();
  const [days, setDays] = useState<7 | 30 | 90>(30), [refresh, setRefresh] = useState(0);
  const [report, setReport] = useState<FunnelReport | null>(null), [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setReport(null); setError("");
    void (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Inicia sesión para ver la medición.");
        const response = await fetch(`/api/admin/analytics/funnel?days=${days}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("No pudimos cargar la medición. Vuelve a intentarlo.");
        const data = await response.json();
        if (!controller.signal.aborted) setReport(data);
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "No pudimos cargar la medición."); }
    })();
    return () => controller.abort();
  }, [days, refresh, getToken]);
  const counts = report?.totals;
  return <section className="card" aria-label="Recorrido de compra" style={{ padding: 20, flex: "none", marginBottom: 16 }}>
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <h2 className="display" style={{ fontSize: 23, margin: 0 }}>De visita a pedido</h2>
      <div style={{ display: "flex", gap: 4 }}>
        {([7, 30, 90] as const).map(value => <button type="button" className="btn" key={value} aria-pressed={days === value} onClick={() => setDays(value)} style={{ padding: "6px 10px", fontSize: 12, background: days === value ? "var(--ink)" : "var(--cream-alt)", color: days === value ? "var(--cream)" : "var(--ink)" }}>{value} días</button>)}
        <button type="button" className="btn btn-outline" onClick={() => setRefresh(n => n + 1)} style={{ padding: "6px 10px", fontSize: 12 }}>Actualizar</button>
      </div>
    </div>
    <p style={{ fontSize: 12, color: "var(--text-faint)", lineHeight: 1.5 }}>Sesiones que llegan a cada etapa, contadas una vez. No son personas únicas ni cantidad de pedidos.</p>
    {error ? <p role="alert">{error}</p> : !report ? <p role="status">Cargando recorrido de compra…</p> : <>
      <p style={{ fontSize: 12 }}>{report.from} — {report.to} · hora de Nueva York{report.trackingSince ? ` · datos desde ${report.trackingSince}` : ""}</p>
      {!counts!.visit ? <p role="status">Todavía no hay visitas registradas en este período. La medición empieza con las nuevas visitas; no recupera visitas anteriores.</p> : <>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, margin: "20px 0" }}>
          <span>Conversión a pago</span><strong className="display" style={{ fontSize: 30, color: "var(--terracotta)" }}>{percent(counts!.paid, counts!.visit)}</strong>
        </div>
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 14 }}>
          {FUNNEL_STAGES.map((key, index) => {
            const count = counts![key], previous = index ? counts![FUNNEL_STAGES[index - 1]] : count;
            return <li key={key}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 13 }}><span>{index + 1}. {LABELS[index]}</span><strong>{count.toLocaleString("es")}</strong></div>
              <div aria-hidden="true" style={{ height: 7, borderRadius: 20, background: "var(--cream-alt)", margin: "6px 0" }}><div style={{ width: `${100 * count / counts!.visit}%`, height: "100%", borderRadius: 20, background: index === 4 ? "var(--terracotta)" : "var(--ink)" }} /></div>
              {index > 0 && <div style={{ fontSize: 11, color: "var(--text-faint)" }}>{percent(count, previous)} de la etapa anterior · {previous - count} sin avanzar todavía</div>}
            </li>;
          })}
        </ol>
        <h3 style={{ marginTop: 24, fontSize: 15 }}>Origen de las visitas</h3>
        <div style={{ overflowX: "auto" }}><table style={{ width: "100%", textAlign: "left", fontSize: 12, borderSpacing: "0 10px" }}>
          <thead><tr><th scope="col">Origen</th><th scope="col">Visitas</th><th scope="col">Con pedido</th><th scope="col">Con pago</th><th scope="col">Conversión</th></tr></thead>
          <tbody>{report.sources.toSorted((a, b) => b.counts.visit - a.counts.visit).map(row => <tr key={row.source}><th scope="row" style={{ fontWeight: 400 }}>{SOURCES[row.source]}</th><td>{row.counts.visit}</td><td>{row.counts.order}</td><td>{row.counts.paid}</td><td>{percent(row.counts.paid, row.counts.visit)}</td></tr>)}</tbody>
        </table></div>
        <p style={{ fontSize: 12 }}>{report.devices.map(row => `${row.device === "mobile" ? "Móvil / táctil" : "Ordenador"}: ${row.counts.visit} visitas · ${percent(row.counts.paid, row.counts.visit)} a pago`).join(" · ")}</p>
      </>}
      <p style={{ fontSize: 11, lineHeight: 1.6, color: "var(--text-faint)", marginTop: 20 }}>Cada pago se atribuye al día de inicio de su visita, aunque se confirme después (hasta 90 días). Un carrito o un pedido sin pago puede completarse más tarde. Se excluyen las sesiones del equipo identificado y las versiones de prueba. Los bloqueadores y las preferencias de privacidad pueden reducir el recuento. Las devoluciones no borran una conversión; los ingresos se consultan abajo.</p>
    </>}
  </section>;
}
