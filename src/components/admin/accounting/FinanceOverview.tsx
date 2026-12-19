"use client";
import { useMemo } from "react";
import { ledgerToday, type AccountingData } from "@/lib/accounting";
import { monthlyResult, monthRange } from "@/lib/profitability";
import { fmtCents } from "@/lib/format";
import type { Section } from "@/lib/panelNav";
import Icon, { type IconName } from "@/components/ui/Icon";
import BalanceTracking from "./BalanceTracking";
import { useAccountingData } from "./useAccountingData";
import { dateLabel } from "./workspaceFormat";
import styles from "../dailyWork.module.css";

const links: [Section, IconName, string, string][] = [
  ["ventas", "card", "Ventas", "Pedidos cobrados y devoluciones"],
  ["gastos", "note", "Gastos y facturas", "Compras y cuentas por pagar"],
  ["rentabilidad", "sparkle", "Rentabilidad", "Resultado y márgenes por producto"],
  ["saldos", "bank", "Banco y efectivo", "Saldos estimados y cobros pendientes"],
  ["costos", "medialuna", "Recetas y costos", "Ingredientes y envases"],
];

export default function FinanceOverview({ balances, go, demoData }: {
  balances: boolean; go: (section: Section) => void; demoData?: AccountingData;
}) {
  // The overview and balance pages only read the existing ledger on mount.
  const { data, busy, error, notice, load, run } = useAccountingData(demoData, true);
  const today = ledgerToday();
  const range = useMemo(() => monthRange(today.slice(0, 7), today), [today]);
  const figures = useMemo(() => data && monthlyResult(data, range).current, [data, range]);
  return <div className={styles.home}>
    {error && <p role="alert">{error} <button className="btn" disabled={busy} onClick={() => void load()}>Actualizar</button></p>}
    {notice && <p role="status">{notice}</p>}
    {!data && !error && <p role="status">Cargando el libro…</p>}
    {balances ? <>
      {data && <BalanceTracking data={data} today={today} busy={busy} run={run} demo={!!demoData} refresh={() => void load()} />}
      <button type="button" className="btn" onClick={() => go("finanzas")}>Ver resumen financiero</button>
    </> : <>
      {figures && <section className={styles.sales} aria-label="Libro del mes">
        <header><h2>Este mes</h2><button type="button" disabled={busy} onClick={() => void load()}>Actualizar</button></header>
        <p>{dateLabel(range.from)} – {dateLabel(range.to)} · Libro contable</p>
        {figures.partial && <p role="status">Datos parciales. {figures.reasons[0] || "Quedan diferencias por revisar en el libro."}</p>}
        <dl>
          <div><dt>Ingresos</dt><dd>{figures.activity ? fmtCents(figures.income) : "—"}</dd></div>
          <div><dt>Gastos</dt><dd>{figures.activity ? fmtCents(figures.expenses) : "—"}</dd></div>
          <div><dt>Resultado estimado</dt><dd>{figures.result !== null ? fmtCents(figures.result) : figures.partial ? "Pendiente" : "—"}</dd></div>
        </dl>
        {!figures.partial && !figures.activity && <p>Sin movimientos registrados este mes.</p>}
        {figures.feesOnly && <small>Los únicos gastos registrados son comisiones.</small>}
      </section>}
      <nav className={styles.workflow} aria-label="Consultar finanzas">
        {links.map(([key, icon, label, description]) => <button key={key} type="button" onClick={() => go(key)}>
          <Icon name={icon} size={21}/><span><strong>{label}</strong><small>{description}</small></span><Icon name="chevronRight" size={16}/>
        </button>)}
      </nav>
    </>}
  </div>;
}
