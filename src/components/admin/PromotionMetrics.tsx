"use client";
import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { couponDate } from '@/lib/coupon';
import { fmtCents } from '@/lib/money';
import { promotionCsv, type PromotionReport } from '@/lib/promotionMetrics';
import type { Coupon } from '@/lib/types';
import styles from './PromotionMetrics.module.css';

const recent = (days: number) => ({ from: couponDate(Date.now() - (days - 1) * 86400000), to: couponDate(Date.now()) });
function download(name: string, rows: (string | number)[][]) {
  const url = URL.createObjectURL(new Blob([promotionCsv(rows)], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export default function PromotionMetrics({ coupons }: { coupons: Coupon[] }) {
  const { getToken } = useAuth();
  const [range, setRange] = useState(() => recent(30)), [draft, setDraft] = useState(() => recent(30));
  const [report, setReport] = useState<PromotionReport | null>(null), [error, setError] = useState('');
  const [busy, setBusy] = useState(true), [refresh, setRefresh] = useState(0);
  const [search, setSearch] = useState(''), [selected, setSelected] = useState(''), [limit, setLimit] = useState(50);
  useEffect(() => {
    const controller = new AbortController();
    setBusy(true); setError(''); setReport(null); setSelected('');
    void (async () => {
      const token = await getToken();
      if (!token) throw new Error('Recarga la página para verificar tu sesión.');
      const res = await fetch(`/api/admin/coupons/metrics?${new URLSearchParams(range)}`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal, cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudieron cargar las métricas.');
      if (!controller.signal.aborted) setReport(data);
    })().catch(e => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudieron cargar las métricas.'); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [range, refresh, getToken]);
  const campaign = (code: string) => coupons.find(c => c.code === code)?.partner || '';
  const rows = report?.codes.filter(c => `${c.code} ${campaign(c.code)}`.toLowerCase().includes(search.toLowerCase())) ?? [];
  const details = report?.orders.filter(o => o.code === selected) ?? [];
  function exportSummary() {
    if (!report) return;
    download(`NOT-promociones-${range.from}-${range.to}.csv`, [
      ['Desde (NY)', 'Hasta (NY)', 'Código', 'Campaña', 'Pedidos creados', 'Pedidos con cobro', 'Clientes con cobro', 'Pendientes', 'Cancelados sin pago', 'Pedidos con reembolso', 'Cobrado USD', 'Reembolsado USD', 'Neto cobrado USD', 'Descuentos registrados USD', 'Ticket medio cobrado USD', 'Pedidos con cobro %'],
      ...rows.map(c => [range.from, range.to, c.code, campaign(c.code), c.orders, c.paidOrders, c.customers, c.pendingOrders, c.cancelledUnpaidOrders, c.refundedOrders, (c.collectedCents/100).toFixed(2), (c.refundedCents/100).toFixed(2), (c.netCents/100).toFixed(2), (c.discountCents/100).toFixed(2), (c.averageCents/100).toFixed(2), c.paymentRate.toFixed(1)]),
    ]);
  }
  return <section className={styles.section} aria-label="Resultados de promociones">
    <div className={styles.heading}><div><span className={styles.eyebrow}>RENDIMIENTO</span><h3>Qué aporta cada código</h3></div><button className="btn" disabled={!report || busy || !rows.length} onClick={exportSummary}>Exportar CSV</button></div>
    <div className={styles.presets} aria-label="Períodos rápidos">{[7,30,90].map(days => <button className="btn" key={days} onClick={() => { const r = recent(days); setDraft(r); setRange(r); }}>Últimos {days} días</button>)}</div>
    <form className={styles.filters} onSubmit={e => { e.preventDefault(); setRange({ ...draft }); setRefresh(n => n + 1); }}>
      <label>Desde<input className="field" type="date" required value={draft.from} onChange={e => setDraft(d => ({ ...d, from: e.target.value }))} /></label>
      <label>Hasta<input className="field" type="date" required min={draft.from} value={draft.to} onChange={e => setDraft(d => ({ ...d, to: e.target.value }))} /></label>
      <button className="btn btn-terracotta" disabled={busy}>Actualizar informe</button>
    </form>
    <p className={styles.note}>Pedidos creados entre las fechas elegidas, en Nueva York, con su estado de pago actual. Solo los cobros confirmados suman ingresos. Los pendientes no consumen el descuento de primera compra.</p>
    {busy && <p role="status">Calculando resultados…</p>}
    {error && <p role="alert">{error} <button className="btn" onClick={() => setRefresh(n => n + 1)}>Reintentar</button></p>}
    {report && <>
      <div className={styles.stats}>{[
        ['Neto cobrado', fmtCents(report.totals.netCents)], ['Pedidos con cobro', report.totals.paidOrders], ['Clientes con cobro', report.totals.customers],
        ['Descuentos registrados', fmtCents(report.totals.discountCents)], ['Ticket medio cobrado', fmtCents(report.totals.averageCents)], ['Pendientes de pago', report.totals.pendingOrders],
      ].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
      <p className={styles.note}>Resumen de todos los códigos del período. Cobrado: {fmtCents(report.totals.collectedCents)} · Reembolsado: {fmtCents(report.totals.refundedCents)}. El neto resta reembolsos; incluye delivery y cargos de tarjeta, sin propinas. No representa beneficio. Los descuentos son los registrados actualmente en los pedidos con cobro.</p>
      <label className={styles.search}>Buscar resultados por código o campaña<input className="field" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Instagram, verano, colaboración…" /></label>
      {!rows.length ? <p>No hay pedidos con códigos para estas fechas y este filtro.</p> : <div className={styles.tableWrap}><table><caption>Resultados por código · {range.from} — {range.to}</caption><thead><tr><th>Código / campaña</th><th>Pedidos</th><th>Con cobro</th><th>Pendientes</th><th>Neto cobrado</th><th>Descuentos</th><th>Ticket medio</th><th>% con cobro</th></tr></thead><tbody>{rows.map(c => <tr key={c.code}>
        <td><button className={styles.code} onClick={() => { setSelected(c.code); setLimit(50); }} aria-expanded={selected === c.code}>{c.code}</button><small>{campaign(c.code) || 'Sin etiqueta'}</small></td><td>{c.orders}</td><td>{c.paidOrders}</td><td>{c.pendingOrders}</td><td>{fmtCents(c.netCents)}</td><td>{fmtCents(c.discountCents)}</td><td>{fmtCents(c.averageCents)}</td><td>{c.paymentRate.toFixed(1)}%</td>
      </tr>)}</tbody></table></div>}
      <p className={styles.note}>El porcentaje compara pedidos con cobro frente a pedidos creados con ese código; no mide visitas a la web. Pulsa un código para ver sus pedidos. Los códigos sin pedidos no aparecen en el informe.</p>
      {selected && <div className={styles.details}>
        <div className={styles.heading}><h4>Pedidos · {selected}</h4><div className={styles.presets}><button className="btn" onClick={() => download(`NOT-${selected}-${range.from}-${range.to}-pedidos.csv`, [
          ['Pedido', 'Fecha creación NY', 'Código', 'Estado', 'Cobrado USD', 'Reembolsado USD', 'Neto USD', 'Descuento registrado USD'],
          ...details.map(o => [o.orderNum, couponDate(o.createdAt), o.code, o.status, (o.collectedCents/100).toFixed(2), (o.refundedCents/100).toFixed(2), (o.netCents/100).toFixed(2), (o.discountCents/100).toFixed(2)]),
        ])}>Exportar pedidos</button><button className="btn" onClick={() => setSelected('')}>Cerrar detalle</button></div></div>
        <div className={styles.tableWrap}><table><thead><tr><th>Pedido</th><th>Creado</th><th>Estado</th><th>Cobrado</th><th>Reembolsado</th><th>Neto</th></tr></thead><tbody>{details.slice(0,limit).map(o => <tr key={o.id}><td>{o.orderNum}</td><td>{couponDate(o.createdAt)}</td><td>{o.status}</td><td>{fmtCents(o.collectedCents)}</td><td>{fmtCents(o.refundedCents)}</td><td>{fmtCents(o.netCents)}</td></tr>)}</tbody></table></div>
        {details.length > limit && <button className="btn" onClick={() => setLimit(n => n + 50)}>Ver más pedidos ({limit} de {details.length})</button>}
      </div>}
      <p className={styles.note}>Actualizado: {new Date(report.generatedAt).toLocaleString('es-US', { timeZone: 'America/New_York' })} · Nueva York</p>
    </>}
  </section>;
}
