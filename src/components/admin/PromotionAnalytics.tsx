"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { couponDate, couponDateBoundary } from "@/lib/coupon";
import { fmtCents } from "@/lib/format";
import { filterPromotionOrders, promotionSummary, promotionCsv, promotionTimeline, PROMO_STATES, type PromotionPage, type PromotionOrder } from "@/lib/promotionMetrics";
import type { Coupon } from "@/lib/types";
import styles from "./PromotionAnalytics.module.css";

export default function PromotionAnalytics({ coupons }: { coupons: Coupon[] }) {
  const { getToken, user, isAdmin } = useAuth();
  const tokenRef = useRef(getToken); tokenRef.current = getToken;
  const generation = useRef(0), controller = useRef<AbortController | null>(null), working = useRef(false);
  const [rows, setRows] = useState<PromotionOrder[]>([]), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [complete, setComplete] = useState(false), [scanned, setScanned] = useState(0), [excluded, setExcluded] = useState(0);
  const [updated, setUpdated] = useState<number | null>(null);
  const progress = useRef({ cursor: null as string | null, asOf: 0 });
  const [from, setFrom] = useState(""), [to, setTo] = useState(""), [code, setCode] = useState(""), [campaign, setCampaign] = useState("");
  const [detailState, setDetailState] = useState("all"), [detailPage, setDetailPage] = useState(1);
  const [sort, setSort] = useState("net");
  const load = useCallback(async (reset = false) => {
    if (working.current || !user || !isAdmin) return;
    working.current = true; setBusy(true); setError("");
    const gen = generation.current, abort = new AbortController(); controller.current = abort;
    if (reset) { progress.current = { cursor: null, asOf: 0 }; setRows([]); setScanned(0); setExcluded(0); setComplete(false); setUpdated(null); }
    try {
      const token = await tokenRef.current();
      if (!token) throw new Error("Tu sesión terminó. Vuelve a iniciar sesión.");
      // Bound one load to 5,000 source documents. The next page is explicit,
      // never represented as complete or used for a misleading full CSV.
      for (let batch = 0; batch < 20; batch++) {
        if (abort.signal.aborted || gen !== generation.current) return;
        const p = progress.current;
        const params = new URLSearchParams();
        if (p.cursor) params.set("cursor", p.cursor);
        if (p.asOf) params.set("asOf", String(p.asOf));
        const response = await fetch(`/api/admin/promotions?${params}`, { headers: { Authorization: `Bearer ${token}` }, signal: abort.signal, cache: "no-store" });
        const page = await response.json() as PromotionPage & { error?: string };
        if (!response.ok) throw new Error(page.error || "No se pudieron cargar las métricas.");
        if (!Array.isArray(page.orders) || !Number.isSafeInteger(page.asOf) || !Number.isSafeInteger(page.scanned) || !Number.isSafeInteger(page.excluded)
          || page.nextCursor !== null && typeof page.nextCursor !== "string" || page.nextCursor && page.nextCursor === p.cursor) throw new Error("La página de resultados está incompleta. Inténtalo de nuevo.");
        if (abort.signal.aborted || gen !== generation.current) return;
        progress.current = { cursor: page.nextCursor, asOf: page.asOf };
        setRows(prev => [...new Map([...prev, ...page.orders].map(row => [row.id, row])).values()]);
        setScanned(n => n + page.scanned); setExcluded(n => n + page.excluded);
        if (!page.nextCursor) { setComplete(true); setUpdated(Date.now()); break; }
      }
    } catch (e) { if (!abort.signal.aborted && gen === generation.current) setError(e instanceof Error ? e.message : "No se pudieron cargar las métricas."); }
    finally { if (gen === generation.current) { working.current = false; setBusy(false); } }
  }, [user?.uid, isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    generation.current++; working.current = false; setRows([]); setComplete(false); setScanned(0); setExcluded(0); setError(""); setUpdated(null);
    void load(true);
    return () => { generation.current++; controller.current?.abort(); working.current = false; };
  }, [load]);
  useEffect(() => setDetailPage(1), [from, to, code, campaign, detailState]);
  const dateError = (!!from && !Number.isFinite(couponDateBoundary(from))) || (!!to && !Number.isFinite(couponDateBoundary(to, true))) || (!!from && !!to && from > to);
  const filtered = useMemo(() => filterPromotionOrders(rows, from, to, code).filter(o => !campaign || (coupons.find(c => c.code === o.code)?.partner || "Sin campaña") === campaign), [rows, from, to, code, campaign, coupons]);
  const total = promotionSummary(filtered);
  const allCodes = [...new Set([...coupons.map(c => c.code), ...rows.map(o => o.code)])].sort();
  const campaigns = [...new Set(coupons.map(c => c.partner || "Sin campaña"))].sort();
  const codeRows = [...new Set(filtered.map(o => o.code))].map(code => ({ code, ...promotionSummary(filtered.filter(o => o.code === code)) })).sort((a, b) => sort === "orders" ? b.paid - a.paid : sort === "code" ? a.code.localeCompare(b.code) : b.netCents - a.netCents);
  const details = filtered.filter(o => detailState === "all" || o.state === detailState).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const monthly = promotionTimeline(filtered), maxMonth = Math.max(1, ...monthly.map(m => m.netCents));
  const exportCsv = (detailed: boolean) => {
    if (!complete || busy || error || dateError) return;
    const csv = promotionCsv(detailed ? details : filtered, coupons, detailed);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a"); a.href = url; a.download = `NOT-promociones-${detailed ? "pedidos" : "resumen"}-${couponDate(Date.now())}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  if (!user || !isAdmin) return <p role="alert">Esta sección requiere acceso de administración.</p>;
  return <section className={styles.panel} aria-label="Resultados de promociones">
    <header className={styles.header}><div><h2>Resultados de promociones</h2><p className={styles.muted}>Compara códigos con pedidos reales. Los importes pendientes no cuentan como cobros.</p></div><button className="btn" disabled={busy} onClick={() => void load(true)}>{busy ? "Cargando…" : "Actualizar resultados"}</button></header>
    <div className={styles.status} role={error ? "alert" : "status"}>
      {error ? <p>{error}</p> : <p>{complete ? `Historial consultado completo · ${scanned} pedidos revisados${updated ? ` · ${new Date(updated).toLocaleTimeString("es-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" })} (NY)` : ""}.` : `Resultados parciales · ${scanned} pedidos revisados. ${busy ? "Cargando más páginas…" : "Falta consultar el resto del historial."}`}</p>}
      {excluded > 0 && <p>{excluded} pedidos de prueba excluidos.</p>}
      {!complete && !busy && <button className="btn" onClick={() => void load()}>Continuar la consulta</button>}
    </div>
    <div className={styles.filters}>
      <label>Pedido creado desde<input className="field" type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label>Hasta<input className="field" type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} /></label>
      <label>Código<select className="field" value={code} onChange={e => setCode(e.target.value)}><option value="">Todos los códigos</option>{allCodes.map(c => <option key={c}>{c}</option>)}</select></label>
      <label>Campaña actual<select className="field" value={campaign} onChange={e => setCampaign(e.target.value)}><option value="">Todas las campañas</option>{campaigns.map(c => <option key={c}>{c}</option>)}</select></label>
    </div>
    <div className={styles.actions}><button className="btn" onClick={() => { setFrom(""); setTo(""); setCode(""); setCampaign(""); setDetailState("all"); }}>Todo el historial</button><button className="btn" onClick={() => { const today = couponDate(Date.now()); setFrom(today.slice(0, 7) + "-01"); setTo(today); }}>Este mes</button><button className="btn" onClick={() => { setFrom(couponDate(Date.now() - 29 * 86400000)); setTo(couponDate(Date.now())); }}>Últimos 30 días</button></div>
    {dateError && <p role="alert">Revisa las fechas: el inicio no puede ser posterior al final.</p>}
    <div className={styles.cards}>
      {[
        ["Neto cobrado", fmtCents(total.netCents), "Cobros menos devoluciones; incluye envío, recargo y propinas."],
        ["Pedidos con cobro", total.paid, `${total.orders} pedidos creados con código.`],
        ["Descuentos con cobro", fmtCents(total.paidDiscountCents), "Descuento guardado en pedidos con pago, incluso si se devolvieron."],
        ["Pendientes de pago", total.pending, `${fmtCents(total.reservedDiscountCents)} en descuentos reservados, incluidos pagos fallidos.`],
        ["Compradores identificados", total.uniquePaid, total.unidentifiedPaid ? `${total.unidentifiedPaid} pedidos con cobro sin identidad disponible.` : "Por correo normalizado o cuenta; no por visitas."],
        ["Ticket neto promedio", fmtCents(total.averageCents), "Neto cobrado / pedidos con cobro."],
        ["Importe reembolsado", fmtCents(total.refundCents), `${total.refunded} pedidos con devolución.`],
        ["Pedidos con cobro / creados", `${total.paidRate.toFixed(1)}%`, "No es la conversión de visitas ni una medida de beneficio."],
      ].map(([label, value, help]) => <article className={styles.card} key={label}><span>{label}</span><strong>{dateError || (!complete && scanned === 0) ? "—" : value}</strong><small>{help}</small></article>)}
    </div>
    <p className={styles.muted}>{total.cancelled} cancelados · {total.failed} con pago fallido · Cobro bruto {fmtCents(total.grossCents)} · Propinas {fmtCents(total.tipCents)} · Saldo adicional por cobrar {fmtCents(total.balanceDueCents)}.</p>
    {total.review > 0 && <p className={styles.status} role="alert">{total.review} pedidos requieren revisión del registro de pago. Los importes dudosos no se inventan; abre el detalle antes de usar estas cifras para un cierre.</p>}
    <div className={styles.actions}><button className="btn" disabled={!complete || busy || !!error || !!dateError} onClick={() => exportCsv(false)}>Exportar resumen CSV</button><button className="btn" disabled={!complete || busy || !!error || !!dateError} onClick={() => exportCsv(true)}>Exportar pedidos CSV</button><label>Ordenar <select className="field" value={sort} onChange={e => setSort(e.target.value)}><option value="net">Mayor cobro neto</option><option value="orders">Más pedidos con cobro</option><option value="code">Código</option></select></label></div>
    <div className={styles.tableWrap}><table className={styles.table}><caption>Comparativa por código</caption><thead><tr><th>Código / campaña actual</th><th>Pedidos</th><th>Con cobro</th><th>Pendientes</th><th>Cancelados</th><th>Con devolución</th><th>Descuentos con cobro</th><th>Neto cobrado</th></tr></thead><tbody>
      {codeRows.map(t => <tr key={t.code}><td><button className={styles.code} onClick={() => setCode(t.code)}>{t.code}</button><span className={styles.sub}>{coupons.find(c => c.code === t.code)?.partner || "Sin campaña"}{!coupons.some(c => c.code === t.code) ? " · Código histórico" : ""}</span></td><td>{t.orders}</td><td>{t.paid}</td><td>{t.pending}</td><td>{t.cancelled}</td><td>{t.refunded}</td><td>{fmtCents(t.paidDiscountCents)}</td><td><strong>{fmtCents(t.netCents)}</strong></td></tr>)}
      {!codeRows.length && <tr><td colSpan={8}>{complete ? "No hay pedidos con promociones para estos filtros." : "Todavía no se han cargado pedidos con promociones."}</td></tr>}
    </tbody></table></div>
    {monthly.length > 0 && <details className={styles.status}><summary>Neto cobrado por mes de creación del pedido</summary><div className={styles.months}>{monthly.map(m => <div className={styles.month} key={m.month}><span>{m.month}</span><div className={styles.track} aria-hidden="true"><div className={styles.bar} style={{ width: `${100 * m.netCents / maxMonth}%` }} /></div><strong>{fmtCents(m.netCents)}</strong></div>)}</div></details>}
    <details className={styles.status}><summary>Pedidos incluidos y acceso al detalle</summary><label>Estado actual <select className="field" value={detailState} onChange={e => setDetailState(e.target.value)}><option value="all">Todos</option>{Object.entries(PROMO_STATES).map(([v, text]) => <option key={v} value={v}>{text}</option>)}</select></label><div className={styles.tableWrap}><table className={styles.table}><thead><tr><th>Pedido</th><th>Código</th><th>Creado (NY)</th><th>Estado actual</th><th>Neto</th></tr></thead><tbody>{details.slice((detailPage - 1) * 50, detailPage * 50).map(o => <tr key={o.id}><td><Link href={`/app/admin?s=pedidos&q=${encodeURIComponent(o.orderNum)}`}>{o.orderNum}</Link>{o.review ? " · Revisar" : ""}</td><td>{o.code}</td><td>{o.createdAt ? couponDate(o.createdAt) : "Sin fecha"}</td><td>{PROMO_STATES[o.state]}</td><td>{fmtCents(o.netCents)}</td></tr>)}</tbody></table></div><div className={styles.actions}><button className="btn" disabled={detailPage === 1} onClick={() => setDetailPage(n => n - 1)}>Anterior</button><span>Página {detailPage} de {Math.max(1, Math.ceil(details.length / 50))}</span><button className="btn" disabled={detailPage * 50 >= details.length} onClick={() => setDetailPage(n => n + 1)}>Siguiente</button></div></details>
    <p className={styles.muted}>El período filtra la fecha de creación del pedido en Nueva York, no la fecha del movimiento bancario. Pagos y devoluciones se atribuyen al pedido original según su estado actual. Los pedidos sin fecha solo aparecen en «Todo el historial». Un pedido cancelado o devuelto puede haber tenido un cobro, por eso los contadores no son categorías sumables. La campaña es la etiqueta actual del código. El neto no descuenta comisiones, producción o publicidad: no representa beneficio ni depósitos bancarios.</p>
  </section>;
}
