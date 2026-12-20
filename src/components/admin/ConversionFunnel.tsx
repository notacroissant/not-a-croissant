"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { AI_SOURCES, FUNNEL_STAGES, FUNNEL_SOURCE_LABELS, emptyFunnel, type FunnelReport, type FunnelWindow } from "@/lib/funnel";
import { funnelChange, funnelCsv, funnelInsights, funnelPercent, funnelRate, openCarts } from "@/lib/funnelReport";
import FunnelTrend from "./FunnelTrend";
import FunnelCampaigns from "./FunnelCampaigns";
import ShoppingActivity from "./ShoppingActivity";
import styles from "./ConversionFunnel.module.css";

const LABELS = ["Visita a la tienda", "Productos en el carrito", "Checkout abierto", "Pedido creado", "Pago confirmado"];
const VIEWS = [
  { key: "overview", label: "Resumen" },
  { key: "channels", label: "Canales" },
  { key: "campaigns", label: "Campañas" },
  { key: "activity", label: "Actividad reciente" },
] as const;
type AnalyticsView = typeof VIEWS[number]["key"];
type AnalyticsActions = { onOrders?: () => void; onPayments?: () => void; onSales?: () => void };
const number = (value: number) => value.toLocaleString("es");

function download(report: FunnelReport) {
  const url = URL.createObjectURL(new Blob([funnelCsv(report)], { type: "text/csv;charset=utf-8;" }));
  const link = document.createElement("a");
  link.href = url; link.download = `not-analytics-${report.from}-${report.to}.csv`;
  document.body.appendChild(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Metrics({ report }: { report: FunnelReport }) {
  const { totals, previous, comparisonReady } = report;
  const delta = (current: number, old: number) => comparisonReady ? funnelChange(current, old) : "Aún sin período anterior comparable";
  const conversion = funnelRate(totals.paid, totals.visit), oldConversion = funnelRate(previous.totals.paid, previous.totals.visit);
  const rateDelta = comparisonReady && conversion !== null && oldConversion !== null
    ? `${conversion - oldConversion > 0 ? "+" : ""}${(conversion - oldConversion).toLocaleString("es", { maximumFractionDigits: 1 })} puntos vs. período anterior`
    : comparisonReady ? "Sin sesiones suficientes para comparar" : "Aún sin período anterior comparable";
  return <div className={styles.kpis}>
    <div className={styles.kpi}><span className={styles.kpiLabel}>Sesiones medidas</span><strong className={`display ${styles.value}`}>{number(totals.visit)}</strong><span className={styles.delta}>{delta(totals.visit, previous.totals.visit)}</span></div>
    <div className={styles.kpi}><span className={styles.kpiLabel}>Llegan al checkout</span><strong className={`display ${styles.value}`}>{number(totals.checkout)}</strong><span className={styles.delta}>{delta(totals.checkout, previous.totals.checkout)}</span></div>
    <div className={styles.kpi}><span className={styles.kpiLabel}>Sesiones con pago</span><strong className={`display ${styles.value}`}>{number(totals.paid)}</strong><span className={styles.delta}>{delta(totals.paid, previous.totals.paid)}</span></div>
    <div className={`${styles.kpi} ${styles.conversionKpi}`}><span className={styles.kpiLabel}>Conversión a pago</span><strong className={`display ${styles.value}`}>{funnelPercent(totals.paid, totals.visit)}</strong><span className={styles.delta}>{rateDelta}</span></div>
  </div>;
}

function Overview({ report, onCampaigns }: { report: FunnelReport; onCampaigns: () => void }) {
  const counts = report.totals;
  const carts = openCarts(counts);
  return <>
    <Metrics report={report} />
    {!counts.visit && <div role="status" className={styles.emptyState}><strong>Las próximas visitas empiezan aquí.</strong><p>Todavía no hay visitas registradas en este período. Comparte un enlace de campaña para reconocer de dónde llegan las nuevas sesiones que aceptan la analítica.</p><button type="button" className={styles.button} onClick={onCampaigns}>Preparar un enlace de campaña</button></div>}
    {!report.comparisonReady ? <p className={styles.notice}>Aún no hay historial completo para comparar con {report.previous.from} — {report.previous.to}. La comparación se activará a medida que acumulemos datos.</p> : <p className={styles.muted}>Comparación con {report.previous.from} — {report.previous.to}. Son períodos de igual duración; el actual incluye el día de hoy, todavía incompleto.</p>}
    <FunnelTrend report={report} />
    <div className={styles.columns}>
      <section className={styles.section}><div className={styles.sectionHead}><h3>El recorrido de compra</h3><span className={styles.badge}>Sesiones por etapa</span></div><ol className={styles.funnel}>
        {FUNNEL_STAGES.map((key, index) => {
          const count = counts[key], previous = index ? counts[FUNNEL_STAGES[index - 1]] : count;
          return <li key={key}><div className={styles.stageHead}><span><span className={styles.stageNumber}>{index + 1}</span>{LABELS[index]}</span><strong>{number(count)}</strong></div><div aria-hidden="true" className={styles.bar}><div style={{ width: `${counts.visit ? Math.min(100, 100 * count / counts.visit) : 0}%`, opacity: .45 + index * .1375 }} /></div>{index > 0 && <div className={styles.muted}>{funnelPercent(count, previous)} de la etapa anterior · {number(Math.max(0, previous - count))} sin avanzar todavía</div>}</li>;
        })}
      </ol>
      {carts && <div className={styles.notice}>
        <strong>Carritos sin pedido · {number(carts.total)} de {number(counts.cart)} ({carts.share})</strong>
        <div>Antes de iniciar la compra · {number(carts.beforeCheckout)}</div>
        <div>En el formulario de compra · {number(carts.inCheckout)}</div>
      </div>}
      <p className={styles.muted}>Cada sesión medida cuenta una vez y puede avanzar más tarde. Los pedidos creados con pago pendiente quedan fuera de los carritos sin pedido.</p></section>
      <section className={styles.section}><h3>Qué revisar ahora</h3><p className={styles.muted}>Pistas basadas en estos datos; no explican por sí solas por qué ocurre algo.</p><div className={styles.insights}>{funnelInsights(report).map(insight => <div className={styles.insight} key={insight.title}><strong>{insight.title}</strong><p>{insight.body}</p></div>)}</div></section>
    </div>
  </>;
}

function Channels({ report }: { report: FunnelReport }) {
  const [sort, setSort] = useState<"visits" | "paid">("visits");
  const sources = report.sources.toSorted((a, b) => (sort === "paid" ? b.counts.paid - a.counts.paid : b.counts.visit - a.counts.visit) || b.counts.visit - a.counts.visit);
  return <>
    <div className={styles.sectionHead}><div><h3>Origen de las visitas</h3><p className={styles.muted}>Compara el volumen de sesiones y cuántas alcanzan un pago confirmado.</p></div><label className={styles.field}>Ordenar canales<select className={styles.input} value={sort} onChange={e => setSort(e.target.value as "visits" | "paid")}><option value="visits">Más sesiones</option><option value="paid">Más sesiones con pago</option></select></label></div>
    {!sources.length ? <div className={styles.emptyState}><strong>Aún no hay canales medidos.</strong><p>Cuando entren visitas con analítica aceptada, verás aquí su origen y recorrido.</p></div> : <>
      <div className={styles.sourceOverview}>{sources.slice(0, 3).map(row => <div key={row.source} className={styles.sourceCard}><span>{FUNNEL_SOURCE_LABELS[row.source]}</span><strong>{funnelPercent(row.counts.visit, report.totals.visit)}</strong><span className={styles.muted}>{number(row.counts.visit)} sesiones · {number(row.counts.paid)} con pago</span><div className={styles.bar} aria-hidden="true"><div style={{ width: `${report.totals.visit ? 100 * row.counts.visit / report.totals.visit : 0}%` }} /></div></div>)}</div>
      <div className={styles.tableWrap} tabIndex={0} role="region" aria-label="Resultados por canal; desplaza horizontalmente para ver todas las columnas"><table className={`${styles.table} ${styles.responsiveTable}`}>
        <caption className={styles.srOnly}>Sesiones medidas por canal, del {report.from} al {report.to}</caption>
        <thead><tr><th scope="col">Canal</th><th scope="col">Sesiones / cuota</th><th scope="col">Checkout</th><th scope="col">Con pedido</th><th scope="col">Con pago</th><th scope="col">Conversión a pago</th></tr></thead>
        <tbody>{sources.map(row => <tr key={row.source}><th scope="row">{FUNNEL_SOURCE_LABELS[row.source]}</th><td data-label="Sesiones / cuota">{number(row.counts.visit)}<span className={styles.share}>{funnelPercent(row.counts.visit, report.totals.visit)}</span></td><td data-label="Checkout">{number(row.counts.checkout)}</td><td data-label="Con pedido">{number(row.counts.order)}</td><td data-label="Con pago">{number(row.counts.paid)}</td><td data-label="Conversión a pago">{funnelPercent(row.counts.paid, row.counts.visit)}</td></tr>)}</tbody>
      </table></div>
    </>}
    <div className={styles.notice}>
      <strong>Visitas desde asistentes de IA</strong>
      <p>{number(sources.reduce((total, row) => total + (AI_SOURCES.some(source => source === row.source) ? row.counts.visit : 0), 0))} sesiones identificadas en este período. Cada asistente aparece en la tabla cuando registra visitas. Google puede incluir tanto búsquedas como respuestas de IA.</p>
      <p>Solo contamos sesiones con permiso. Si el enlace o el navegador no indican el origen, la visita puede quedar como «Directo / sin referencia».</p>
    </div>
    <section className={styles.section}><h3>Dispositivos</h3><p className={styles.muted}>Clasificación aproximada entre dispositivos táctiles y ordenador.</p>
      {!report.devices.length ? <p className={styles.empty}>Todavía no hay dispositivos medidos en este período.</p> : <div className={styles.devices}>{report.devices.map(row => <div className={styles.device} key={row.device}><div className={styles.sectionHead}><strong>{row.device === "mobile" ? "Móvil / táctil" : "Ordenador"}</strong><span className={styles.badge}>{funnelPercent(row.counts.visit, report.totals.visit)} del total</span></div><dl className={styles.deviceMetrics}><div><dt>Sesiones</dt><dd>{number(row.counts.visit)}</dd></div><div><dt>Con pago</dt><dd>{number(row.counts.paid)}</dd></div><div><dt>Conversión</dt><dd>{funnelPercent(row.counts.paid, row.counts.visit)}</dd></div></dl></div>)}</div>}
    </section>
  </>;
}

export default function ConversionFunnel({ onOrders, onPayments, onSales }: AnalyticsActions) {
  const { getToken } = useAuth();
  const router = useRouter();
  const [view, setView] = useState<AnalyticsView>("overview");
  const [days, setDays] = useState<FunnelWindow>(30), [refresh, setRefresh] = useState(0);
  const [snapshot, setSnapshot] = useState<{ days: FunnelWindow; report: FunnelReport } | null>(null);
  const [error, setError] = useState(""), [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController(); setError(""); setLoading(true);
    void (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Inicia sesión para ver la medición.");
        const response = await fetch(`/api/admin/analytics/funnel?days=${days}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) });
        if (!response.ok) throw new Error("No pudimos cargar la medición. Vuelve a intentarlo.");
        const data: FunnelReport = await response.json();
        if (!controller.signal.aborted) setSnapshot({ days, report: data });
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error && e.message.startsWith("Inicia sesión") ? e.message : "No pudimos cargar la medición. Vuelve a intentarlo.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [days, refresh, getToken]);
  const report = snapshot?.days === days && !error ? snapshot.report : null;
  return <section className={`card ${styles.panel}`} aria-label="Analítica web">
    <div className={styles.header}><div><p className={styles.eyebrow}>La tienda, en números</p><h2 className={`display ${styles.title}`}>De visita a pedido</h2><p className={styles.intro}>Entiende qué atrae visitas, cómo avanzan y qué publicaciones generan sesiones con pago.</p></div>
      {onSales ? <button type="button" className={styles.button} onClick={onSales}>Ver ingresos en Ventas ↗</button> : <a className={styles.button} href="/app/admin?s=ventas">Ver ingresos en Ventas ↗</a>}
    </div>
    <nav className={styles.viewNav} aria-label="Vistas de analítica">{VIEWS.map(item => <button type="button" key={item.key} aria-current={view === item.key ? "page" : undefined} className={styles.viewButton} onClick={() => setView(item.key)}>{item.label}</button>)}</nav>
    {view !== "activity" && <>
      <div className={styles.controls}><div className={styles.toolbar} role="group" aria-label="Período de medición">{([1, 7, 30, 90] as const).map(value => <button type="button" className={styles.button} key={value} aria-pressed={days === value} onClick={() => setDays(value)}>{value === 1 ? "Hoy" : `${value} días`}</button>)}</div><div className={styles.toolbar}><button type="button" className={styles.button} disabled={loading} onClick={() => setRefresh(n => n + 1)}>{loading && report ? "Actualizando…" : "Actualizar"}</button><button type="button" className={styles.button} disabled={!report || loading} onClick={() => report && download(report)}>Exportar CSV</button></div></div>
      <p className={styles.scope}>Cada sesión cuenta una vez por etapa; no son personas únicas ni cantidad de pedidos. Solo navegación con analítica aceptada.</p>
      {error ? <div role="alert" className={styles.errorState}><strong>Medición no disponible</strong><p>{error}</p><button type="button" className={styles.button} onClick={() => setRefresh(n => n + 1)}>Reintentar</button></div> : !report ? <p role="status" className={styles.loading}>Cargando recorrido de compra…</p> : <div className={styles.period}><span>{report.from} — {report.to} · hora de Nueva York<br />{report.trackingSince ? `datos desde ${report.trackingSince}` : "Esperando las primeras visitas"} · hoy está en curso</span><span>{loading ? "Actualizando la lectura…" : `Actualizado a las ${new Date(report.generatedAt).toLocaleTimeString("es", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" })}`}</span></div>}
    </>}
    <div className={styles.view} hidden={view !== "overview" || !report} aria-busy={loading}>
      {report && <Overview report={report} onCampaigns={() => setView("campaigns")} />}
    </div>
    <div className={styles.view} hidden={view !== "channels" || !report} aria-busy={loading}>{report && <Channels report={report} />}</div>
    <div className={styles.view} hidden={view !== "campaigns" || !report} aria-busy={loading}>
      <FunnelCampaigns campaigns={report?.campaigns ?? []} onCreated={campaign => setSnapshot(current => current && !current.report.campaigns.some(c => c.id === campaign.id) ? { ...current, report: { ...current.report, campaigns: [{ ...campaign, counts: emptyFunnel(), previousCounts: emptyFunnel() }, ...current.report.campaigns] } } : current)} />
    </div>
    {view === "activity" && <div className={styles.activityView}><p className={styles.scope}>Esta vista muestra interacciones de los últimos 5 minutos y se actualiza cada 15 segundos. Es independiente del período del informe.</p><ShoppingActivity onOrders={onOrders ?? (() => router.push("/app/admin?s=pedidos"))} onPayments={onPayments ?? (() => router.push("/app/admin?s=pagos"))} /></div>}
    {view !== "activity" && <details className={`${styles.detail} ${styles.methodology}`}><summary>Qué estamos midiendo y cómo influyen las cookies</summary><div className={styles.explanations}>
      <div><strong>La cobertura es parcial</strong><p>Solo se mide después de aceptar las cookies de análisis. Rechazarlas, usar bloqueadores o activar las opciones de privacidad del navegador puede reducir el recuento. Este panel no calcula cuántas personas aceptan o rechazan el banner.</p></div>
      <div><strong>Sesiones y fechas</strong><p>Cada pago se atribuye al día de inicio de su visita, aunque se confirme después (hasta 90 días). Una sesión puede contener varios pedidos y solo cuenta una vez. Los días anteriores al inicio de la medición no tienen datos; no se recuperan visitas pasadas.</p></div>
      <div><strong>Los importes están en Ventas</strong><p>Las devoluciones no borran una conversión. El dinero cobrado, las devoluciones y las comisiones se consultan en Ventas; aquí no se calcula rentabilidad publicitaria.</p></div>
      <div><strong>Qué incluye la exportación</strong><p>El CSV contiene datos agregados del período actual y el anterior, días, canales, dispositivos y campañas. No contiene fichas de clientes. Se excluyen las sesiones del equipo identificado y las versiones de prueba.</p></div>
    </div></details>}
  </section>;
}
