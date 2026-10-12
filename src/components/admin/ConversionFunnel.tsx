"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { FUNNEL_STAGES, FUNNEL_SOURCE_LABELS, emptyFunnel, type FunnelReport, type FunnelWindow } from "@/lib/funnel";
import { funnelChange, funnelCsv, funnelInsights, funnelPercent, funnelRate } from "@/lib/funnelReport";
import FunnelTrend from "./FunnelTrend";
import FunnelCampaigns from "./FunnelCampaigns";
import styles from "./ConversionFunnel.module.css";

const LABELS = ["Visitas a la tienda", "Con productos en carrito", "Checkout abierto", "Pedido creado", "Pago confirmado"];
const number = (value: number) => value.toLocaleString("es");
function download(report: FunnelReport) {
  const url = URL.createObjectURL(new Blob([funnelCsv(report)], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a"); link.href = url; link.download = `not-analytics-${report.from}-${report.to}.csv`;
  document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function ConversionFunnel() {
  const { getToken } = useAuth();
  const [days, setDays] = useState<FunnelWindow>(30), [refresh, setRefresh] = useState(0);
  const [report, setReport] = useState<FunnelReport | null>(null), [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController(); setReport(null); setError("");
    void (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Inicia sesión para ver la medición.");
        const response = await fetch(`/api/admin/analytics/funnel?days=${days}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("No pudimos cargar la medición. Vuelve a intentarlo.");
        const data = await response.json(); if (!controller.signal.aborted) setReport(data);
      } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "No pudimos cargar la medición."); }
    })();
    return () => controller.abort();
  }, [days, refresh, getToken]);
  const counts = report?.totals;
  const delta = (current: number, previous: number) => report?.comparisonReady ? funnelChange(current, previous) : "Aún sin período anterior comparable";
  const conversion = report ? funnelRate(report.totals.paid, report.totals.visit) : null;
  const oldConversion = report ? funnelRate(report.previous.totals.paid, report.previous.totals.visit) : null;
  const rateDelta = report?.comparisonReady && conversion !== null && oldConversion !== null
    ? `${conversion - oldConversion > 0 ? "+" : ""}${(conversion - oldConversion).toLocaleString("es", { maximumFractionDigits: 1 })} puntos vs. período anterior`
    : report?.comparisonReady ? "Sin sesiones suficientes para comparar" : "Aún sin período anterior comparable";
  return <section className={`card ${styles.panel}`} aria-label="Recorrido de compra">
    <div className={styles.header}><div><p className={styles.eyebrow}>La tienda, en números</p><h2 className={`display ${styles.title}`}>De visita a pedido</h2></div><div className={styles.toolbar}>
      {([1, 7, 30, 90] as const).map(value => <button type="button" className={styles.button} key={value} aria-pressed={days === value} onClick={() => setDays(value)}>{value === 1 ? "Hoy" : `${value} días`}</button>)}
      <button type="button" className={styles.button} onClick={() => setRefresh(n => n + 1)}>Actualizar</button>
      <button type="button" className={styles.button} disabled={!report} onClick={() => report && download(report)}>Exportar CSV</button>
    </div></div>
    <p className={styles.intro}>Descubre qué canales traen visitas y en qué paso se quedan. Cada sesión cuenta una vez por etapa; no son personas únicas ni cantidad de pedidos.</p>
    {error ? <p role="alert" className={styles.error}>{error}</p> : !report ? <p role="status">Cargando recorrido de compra…</p> : <>
      <p className={styles.period}>{report.from} — {report.to} · hora de Nueva York{report.trackingSince ? ` · datos desde ${report.trackingSince}` : " · esperando las primeras visitas"}<br />Actualizado a las {new Date(report.generatedAt).toLocaleTimeString("es", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" })} · hoy está en curso.</p>
      <div className={styles.kpis}>
        <div className={styles.kpi}><span className={styles.kpiLabel}>Sesiones medidas</span><strong className={`display ${styles.value}`}>{number(counts!.visit)}</strong><span className={styles.delta}>{delta(counts!.visit, report.previous.totals.visit)}</span></div>
        <div className={styles.kpi}><span className={styles.kpiLabel}>Llegan al checkout</span><strong className={`display ${styles.value}`}>{number(counts!.checkout)}</strong><span className={styles.delta}>{delta(counts!.checkout, report.previous.totals.checkout)}</span></div>
        <div className={styles.kpi}><span className={styles.kpiLabel}>Con pago confirmado</span><strong className={`display ${styles.value}`}>{number(counts!.paid)}</strong><span className={styles.delta}>{delta(counts!.paid, report.previous.totals.paid)}</span></div>
        <div className={styles.kpi}><span className={styles.kpiLabel}>Conversión a pago</span><strong className={`display ${styles.value}`}>{funnelPercent(counts!.paid, counts!.visit)}</strong><span className={styles.delta}>{rateDelta}</span></div>
      </div>
      {!counts!.visit && <p role="status" className={styles.empty}>Todavía no hay visitas registradas en este período. La medición empieza con las nuevas visitas; no recupera visitas anteriores.</p>}
      {!report.comparisonReady ? <p className={styles.notice}>Aún no hay historial completo para comparar con {report.previous.from} — {report.previous.to}. La comparación se activará a medida que acumulemos datos.</p> : <p className={styles.muted}>Comparación con {report.previous.from} — {report.previous.to}. Son períodos de igual duración; el actual incluye el día de hoy, todavía incompleto.</p>}
      <FunnelTrend report={report} />
      <div className={styles.columns}>
        <div className={styles.section}><h3>El recorrido de compra</h3><ol className={styles.funnel}>
          {FUNNEL_STAGES.map((key, index) => {
            const count = counts![key], previous = index ? counts![FUNNEL_STAGES[index - 1]] : count;
            return <li key={key}><div className={styles.stageHead}><span>{index + 1}. {LABELS[index]}</span><strong>{number(count)}</strong></div><div aria-hidden="true" className={styles.bar}><div style={{ width: `${counts!.visit ? 100 * count / counts!.visit : 0}%`, opacity: .45 + index * .1375 }} /></div>{index > 0 && <div className={styles.muted}>{funnelPercent(count, previous)} de la etapa anterior · {Math.max(0, previous - count)} sin avanzar todavía</div>}</li>;
          })}
        </ol><p className={styles.muted}>“Sin avanzar” no significa una venta perdida: esa sesión todavía puede completar el siguiente paso.</p></div>
        <div className={styles.section}><h3>Qué revisar ahora</h3><p className={styles.muted}>Pistas basadas en estos datos; no explican por sí solas por qué ocurre algo.</p><div className={styles.insights}>{funnelInsights(report).map(insight => <div className={styles.insight} key={insight.title}><strong>{insight.title}</strong><p>{insight.body}</p></div>)}</div></div>
      </div>
      <div className={styles.section}><h3>Origen de las visitas</h3>{!report.sources.length ? <p className={styles.empty}>Aún no hay canales medidos en este período.</p> : <div className={styles.tableWrap}><table className={styles.table}>
        <thead><tr><th scope="col">Canal</th><th scope="col">Sesiones / cuota</th><th scope="col">Checkout</th><th scope="col">Con pedido</th><th scope="col">Con pago</th><th scope="col">Conversión</th></tr></thead>
        <tbody>{report.sources.toSorted((a, b) => b.counts.visit - a.counts.visit).map(row => <tr key={row.source}><th scope="row">{FUNNEL_SOURCE_LABELS[row.source]}</th><td>{row.counts.visit}<span className={styles.share}>{funnelPercent(row.counts.visit, counts!.visit)}</span></td><td>{row.counts.checkout}</td><td>{row.counts.order}</td><td>{row.counts.paid}</td><td>{funnelPercent(row.counts.paid, row.counts.visit)}</td></tr>)}</tbody>
      </table></div>}
      <div className={styles.devices}>{report.devices.map(row => <div className={styles.device} key={row.device}><strong>{row.device === "mobile" ? "Móvil / táctil" : "Ordenador"}</strong>{row.counts.visit} sesiones · {row.counts.paid} con pago<br /><span className={styles.muted}>{funnelPercent(row.counts.paid, row.counts.visit)} de conversión a pago</span></div>)}</div></div>
      <FunnelCampaigns campaigns={report.campaigns} onCreated={campaign => setReport(current => current && !current.campaigns.some(c => c.id === campaign.id) ? { ...current, campaigns: [{ ...campaign, counts: emptyFunnel(), previousCounts: emptyFunnel() }, ...current.campaigns] } : current)} />
      <details className={`${styles.detail} ${styles.section}`}><summary>Qué estamos midiendo y cómo influyen las cookies</summary><p>Solo se mide después de aceptar las cookies de análisis. Rechazarlas, usar bloqueadores o activar las opciones de privacidad del navegador puede reducir el recuento. Este panel no calcula cuántas personas aceptan o rechazan el banner.</p><p>Cada pago se atribuye al día de inicio de su visita, aunque se confirme después (hasta 90 días). Se excluyen las sesiones del equipo identificado y las versiones de prueba. Las devoluciones no borran una conversión; los ingresos se consultan abajo.</p><p>El CSV contiene datos agregados del período actual y el anterior, días, canales, dispositivos y campañas. No contiene fichas de clientes.</p></details>
    </>}
  </section>;
}
