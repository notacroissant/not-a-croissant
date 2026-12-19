"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Sheet from "@/components/ui/Sheet";
import { fmtCents } from "@/lib/format";
import { ledgerToday, validLedgerDate, type AccountingData, type Bill } from "@/lib/accounting";
import { expenseReport, expenseCsv, pendingExpenseCsv, type ExpenseBreakdown } from "@/lib/expenseReport";
import { useAccountingData } from "./useAccountingData";
import { dateLabel, originLabel } from "./workspaceFormat";
import { downloadLedgerCsv } from "./downloadLedgerCsv";
import type { CorrectInvoice, Dialog, Mutation } from "./workspaceTypes";
import BalanceTracking from "./BalanceTracking";
import ReceiptLink from "./ReceiptLink";
import styles from "./ExpenseWorkspace.module.css";

const ExpenseForm = dynamic(() => import("./ExpenseForm"), { loading: () => <p role="status">Abriendo formulario…</p> });
const DialogContent = dynamic(() => import("./AccountingDialog").then(module => module.DialogContent), { loading: () => <p role="status">Abriendo detalle…</p> });
const AccountingWorkspace = dynamic(() => import("./AccountingWorkspace"), { loading: () => <p role="status">Abriendo libro contable…</p> });
type ExpenseDialog = Dialog | { type: "expense" } | { type: "cancel"; bill: Bill };
type View = "registered" | "pending" | "summary";
const PAGE_SIZE = 25;
const tabs: { id: View; label: string }[] = [
  { id: "registered", label: "Gastos registrados" },
  { id: "pending", label: "Por pagar" },
  { id: "summary", label: "Resumen" },
];
const titles: Record<ExpenseDialog["type"], string> = {
  expense: "Registrar gasto", invoice: "Subir y revisar factura", settle: "Registrar pago",
  detail: "Detalle del gasto", cancel: "Anular cuenta pendiente", account: "Nueva cuenta o categoría",
  entry: "Registrar movimiento", import: "Importar extracto", opening: "Saldo inicial",
  close: "Períodos contables", ingredients: "Ingredientes y costos", bill: "Cuenta pendiente",
};

function Breakdown({ title, items, empty }: { title: string; items: ExpenseBreakdown[]; empty: string }) {
  const largest = Math.max(1, ...items.map(item => Math.abs(item.amountCents)));
  return <section className={styles.card}>
    <h3>{title}</h3>
    {!items.length ? <p className={styles.muted}>{empty}</p> : <ul className={styles.breakdown}>
      {items.slice(0, 12).map(item => <li key={item.id}>
        <div><span>{item.label}</span><strong>{fmtCents(item.amountCents)}</strong></div>
        <div className={styles.track} aria-hidden="true"><span className={item.amountCents < 0 ? styles.negative : ""} style={{ width: Math.abs(item.amountCents) / largest * 100 + "%" }} /></div>
      </li>)}
    </ul>}
    {items.length > 12 && <p className={styles.muted}>Se muestran los 12 principales. El CSV incluye todo el resultado filtrado.</p>}
  </section>;
}

function CancelPending({ bill, run, busy, onDone }: { bill: Bill; run: Mutation; busy: boolean; onDone: () => void }) {
  const [reason, setReason] = useState("");
  return <form className={styles.cancelForm} onSubmit={async event => {
    event.preventDefault();
    if (reason.trim() && await run({ action: "cancel-bill", id: bill.id, reason })) onDone();
  }}>
    <p><strong>{bill.contact}</strong> · {bill.description}</p>
    <p>Se quitará del saldo por pagar y quedará conservada como anulada en el libro. No se modifica ningún pago bancario.</p>
    <label>Motivo de la anulación<textarea value={reason} onChange={event => setReason(event.target.value)} required maxLength={300} disabled={busy} /></label>
    <button className="btn btn-primary" disabled={busy || !reason.trim()}>{busy ? "Guardando…" : "Anular cuenta pendiente"}</button>
  </form>;
}

export default function ExpenseWorkspace({ demoData, onCosts, onSales, onBalances, addExpense }: {
  onBalances?: () => void; addExpense?: boolean;
  demoData?: AccountingData; onCosts?: () => void; onSales?: () => void;
}) {
  // Opening Gastos reads existing records. Importing legacy sources remains an explicit action.
  const { data, busy, error, notice, load, run, setError } = useAccountingData(demoData, true);
  const today = ledgerToday();
  const [view, setView] = useState<View>("registered");
  const [from, setFrom] = useState(() => ledgerToday().slice(0, 7) + "-01");
  const [to, setTo] = useState(ledgerToday);
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [paymentAccountId, setPaymentAccountId] = useState("");
  const [pendingFilter, setPendingFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<ExpenseDialog | null>(addExpense ? { type: "expense" } : null);
  const dialogBusy = useRef(false);
  const [advanced, setAdvanced] = useState(false);
  const validPeriod = validLedgerDate(from) && validLedgerDate(to) && from <= to && to <= today;
  const report = useMemo(() => data
    ? expenseReport(data, { from, to, today, query, categoryId, paymentAccountId })
    : null, [data, from, to, today, query, categoryId, paymentAccountId]);
  useEffect(() => setPage(1), [view, from, to, query, categoryId, paymentAccountId, pendingFilter]);
  const open = (next: ExpenseDialog) => { dialogBusy.current = false; setError(""); setDialog(next); };
  const close = () => { if (!busy && !dialogBusy.current) { setDialog(null); setError(""); } };
  const onDialogBusy = (locked: boolean) => { dialogBusy.current = locked; };
  const correctInvoice: CorrectInvoice = async (source, duplicateDraftId) => {
    await run({ action: "correct-invoice", sourceType: source.sourceType, id: source.sourceId,
      ...(duplicateDraftId ? { duplicateDraftId } : {}) }, (next, id) => {
      const draft = next.invoiceDrafts?.find(item => item.id === id);
      if (draft) setDialog({ type: "invoice", draft });
      else setError("La corrección está preparada. Actualiza para abrir su borrador.");
    });
  };
  if (!data) return <section className={styles.workspace} aria-label="Gastos">
    <p role={error ? "alert" : "status"}>{error || "Cargando los gastos del negocio…"}</p>
    {error && <button className="btn" onClick={() => void load()}>Volver a intentar</button>}
  </section>;
  if (advanced) return <section className={styles.workspace}>
    <div className={styles.heading}><button className="btn" onClick={() => { setAdvanced(false); void load(); }}>← Volver a Gastos</button><p className={styles.muted}>Libro, cuentas y ajustes contables.</p></div>
    <AccountingWorkspace demoData={demoData} pauseAutoSync />
  </section>;
  const pending = report?.pending.filter(row => pendingFilter === "all"
    || pendingFilter === "overdue" && row.overdue
    || pendingFilter === "partial" && row.paidCents > 0) || [];
  const list = view === "pending" ? pending : report?.rows || [];
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const incomplete = data.purchaseSourcesComplete === false;
  const start = (currentPage - 1) * PAGE_SIZE;
  const resetFilters = () => { setQuery(""); setCategoryId(""); setPaymentAccountId(""); setPendingFilter("all"); };
  const changePeriod = (period: "month" | "previous" | "year") => {
    if (period === "previous") {
      const end = new Date(today.slice(0, 7) + "-01T12:00:00Z");
      end.setUTCDate(0);
      const date = end.toISOString().slice(0, 10);
      setFrom(date.slice(0, 7) + "-01"); setTo(date);
    } else { setFrom(period === "year" ? today.slice(0, 4) + "-01-01" : today.slice(0, 7) + "-01"); setTo(today); }
  };
  const exportRows = () => {
    if (!report || view !== "pending" && !validPeriod) return;
    downloadLedgerCsv(view === "pending" ? "NOT-por-pagar-" + today + ".csv" : "NOT-gastos-" + from + "-" + to + ".csv",
      view === "pending" ? pendingExpenseCsv(pending) : expenseCsv(report.rows));
  };
  const dialogKey = dialog?.type + (dialog && "draft" in dialog ? dialog.draft?.id || "new"
    : dialog && "entry" in dialog ? dialog.entry.id : dialog && "bill" in dialog ? dialog.bill.id : "");
  return <section className={styles.workspace} aria-label="Gastos del negocio">
    {demoData && <p className={styles.demo}>DEMOSTRACIÓN · Datos ficticios. No se registran movimientos.</p>}
    <header className={styles.heading}>
      <div><p className={styles.eyebrow}>CONTABILIDAD · USD</p><h2>Compras y facturas</h2><p className={styles.muted}>Registra tus compras y ten a mano lo que falta por pagar.</p></div>
      <div className={styles.actions}>
        <button className="btn btn-primary" disabled={busy} onClick={() => open({ type: "expense" })}>+ Registrar gasto</button>
        <button className="btn" disabled={busy} onClick={() => open({ type: "invoice" })}>Subir factura</button>
      </div>
    </header>
    {error && <div role="alert" className={styles.warning}>{error}<button className="btn" disabled={busy} onClick={() => void load()}>Actualizar registros</button></div>}
    {notice && <p role="status" className={styles.notice}>{notice}</p>}
    {onBalances ? <button className="btn" onClick={onBalances}>Ver banco y efectivo →</button> : <BalanceTracking data={data} today={today} busy={busy} run={run} demo={!!demoData} refresh={() => void load()} />}
    {data.purchaseSourcesComplete === false && <p role="alert" className={styles.warning}>La lectura de gastos está incompleta. Puedes revisar los registros disponibles, pero los totales y el CSV estarán disponibles cuando se complete la lectura. Actualiza para volver a intentarlo.</p>}
    {!data.config.lastSyncAt && <div className={styles.importNotice}>
      <p>Puedes empezar a registrar gastos. Si utilizaste el registro anterior, importa sus movimientos para incluirlos aquí.</p>
      <button className="btn" disabled={busy || !!demoData} onClick={() => void load(true)}>{busy ? "Actualizando…" : "Importar registros anteriores"}</button>
    </div>}
    {data.config.lastSyncError && <p className={styles.warning}>La última importación quedó incompleta: {data.config.lastSyncError}</p>}
    {!!data.invoiceDrafts?.length && <details className={styles.drafts}>
      <summary>Facturas por revisar <span>{data.invoiceDrafts.length}{data.invoiceDrafts.length === 100 ? "+" : ""}</span></summary>
      <p className={styles.muted}>Revisa los datos detectados. Un borrador todavía no es un gasto ni un pago registrado.</p>
      <ul>{data.invoiceDrafts.map(draft => <li key={draft.id}><div><strong>{draft.invoice.supplier || "Factura subida"}</strong><span>{draft.invoice.number || "Sin referencia"} · {draft.status === "reading" ? "Lectura en curso" : draft.status === "failed" ? "Necesita revisión" : "Lista para revisar"}</span></div><button className="btn" disabled={busy} onClick={() => open({ type: "invoice", draft })}>Revisar factura</button></li>)}</ul>
    </details>}

    {view !== "pending" && <div className={styles.period}>
      <div className={styles.quickDates}><span>Período de gastos</span><button type="button" onClick={() => changePeriod("month")}>Este mes</button><button type="button" onClick={() => changePeriod("previous")}>Mes anterior</button><button type="button" onClick={() => changePeriod("year")}>Este año</button></div>
      <div className={styles.dates}><label>Desde<input type="date" value={from} max={to || today} onChange={event => setFrom(event.target.value)} /></label><label>Hasta<input type="date" value={to} min={from} max={today} onChange={event => setTo(event.target.value)} /></label></div>
    </div>}
    {!validPeriod && view !== "pending" && <p role="alert" className={styles.warning}>Elige un período válido: la fecha inicial debe ser anterior o igual a la final y no puede terminar en el futuro.</p>}
    {report && <div className={styles.metrics}>
      <div className={styles.mainMetric}><span>Gastos netos del período</span><strong>{validPeriod && !incomplete ? fmtCents(report.totals.netCents) : "—"}</strong><small>{incomplete ? "Total pendiente de una lectura completa" : validPeriod ? dateLabel(from) + " — " + dateLabel(to) + " · incluye ajustes" : "Selecciona un período válido en Gastos registrados"}</small></div>
      <button className={styles.metric} onClick={() => { setView("pending"); setPendingFilter("all"); }}><span>Por pagar ahora</span><strong>{incomplete ? "—" : fmtCents(report.totals.payableCents)}</strong><small>{incomplete ? "Saldo pendiente de una lectura completa" : report.totals.payableCount + " facturas abiertas · todas las fechas"}</small></button>
      <button className={styles.metric} onClick={() => { setView("pending"); setPendingFilter("overdue"); }}><span>Vencido</span><strong>{incomplete ? "—" : fmtCents(report.totals.overdueCents)}</strong><small>{incomplete ? "Saldo pendiente de una lectura completa" : report.totals.overdueCount + " facturas con vencimiento anterior a hoy"}</small></button>
      <div className={styles.metric}><span>Sin comprobante</span><strong>{validPeriod && !incomplete ? report.totals.missingReceiptCount : "—"}</strong><small>Documentos del período · excluye comisiones importadas de Stripe</small></div>
    </div>}
    <nav className={styles.tabs} aria-label="Vistas de gastos">{tabs.map(tab => <button type="button" key={tab.id} aria-pressed={view === tab.id} onClick={() => setView(tab.id)}>{tab.label}{tab.id === "pending" && report && !incomplete ? " · " + report.totals.payableCount : ""}</button>)}</nav>
    <div className={styles.filters}>
      <label className={styles.search}>Buscar<input type="search" value={query} placeholder="Proveedor, concepto o referencia" onChange={event => setQuery(event.target.value)} /></label>
      <label>Categoría<select value={categoryId} onChange={event => setCategoryId(event.target.value)}><option value="">Todas las categorías</option>{data.accounts.filter(account => account.type === "expense").map(account => <option key={account.id} value={account.id}>{account.name}{account.archived ? " (archivada)" : ""}</option>)}</select></label>
      {view !== "pending" ? <label>Cuenta relacionada<select value={paymentAccountId} onChange={event => setPaymentAccountId(event.target.value)}><option value="">Todas las cuentas</option>{data.accounts.filter(account => account.money).map(account => <option key={account.id} value={account.id}>{account.name}{account.archived ? " (archivada)" : ""}</option>)}</select></label>
        : <label>Estado<select value={pendingFilter} onChange={event => setPendingFilter(event.target.value)}><option value="all">Todas las pendientes</option><option value="overdue">Vencidas</option><option value="partial">Con pago parcial</option></select></label>}
      <div className={styles.filterActions}><button className="btn" onClick={resetFilters}>Limpiar filtros</button><button className="btn" disabled={busy} onClick={() => void load()}>{busy ? "Actualizando…" : "Actualizar"}</button><button className="btn" disabled={!report || view !== "pending" && !validPeriod || data.purchaseSourcesComplete === false} onClick={exportRows}>Exportar CSV</button></div>
    </div>
    {(query || categoryId || paymentAccountId) && <p className={styles.muted}>Los importes responden a los filtros. La cuenta relacionada solo filtra gastos registrados; no modifica las facturas por pagar.</p>}
    {view === "pending" && paymentAccountId && <p className={styles.muted}>Cuenta aplicada al resumen de gastos: <strong>{data.accounts.find(account => account.id === paymentAccountId)?.name || paymentAccountId}</strong>. <button type="button" className={styles.textButton} onClick={() => setPaymentAccountId("")}>Quitar filtro de cuenta</button></p>}

    {report && validPeriod && view === "registered" && <>
      <p className={styles.listIntro}>{report.rows.length} movimientos del período. Las facturas pendientes se incluyen cuando registras sus pagos; las anulaciones aparecen como ajustes.</p>
      {!report.rows.length ? <div className={styles.empty}><h3>{incomplete ? "No hay gastos disponibles en esta lectura" : "No hay gastos con estos filtros"}</h3><p>{incomplete ? "Actualiza los registros antes de concluir que no hubo gastos." : "Registra una compra, revisa una factura o cambia el período."}</p><button className="btn btn-primary" onClick={() => open({ type: "expense" })}>Registrar gasto</button></div>
        : <ul className={styles.records}>{report.rows.slice(start, start + PAGE_SIZE).map(row => <li key={row.id} className={styles.record}>
          <div className={styles.recordDate}><span>{dateLabel(row.date)}</span><small>{originLabel[row.entry.origin]}</small></div>
          <div className={styles.recordDescription}><strong>{row.description}</strong><span>{row.supplier}{row.reference ? " · " + row.reference : ""}</span><div className={styles.tags}>{row.categories.map(category => <span key={category.id}>{category.label}</span>)}{row.isReversal && <span>Ajuste / anulación</span>}{row.isReversed && <span>Original corregido</span>}</div>{row.paymentAccounts.length > 0 && <small>{row.paymentAccounts.map(account => account.label).join(" · ")}</small>}</div>
          <strong className={styles.amount}>{fmtCents(row.amountCents)}</strong>
          <div className={styles.recordActions}><button className="btn" onClick={() => open({ type: "detail", entry: row.entry })}>Ver detalle</button>{row.receiptUrl && <ReceiptLink url={row.receiptUrl} />}</div>
        </li>)}</ul>}
    </>}
    {report && view === "pending" && <>
      <div className={styles.pendingInfo}><strong>Saldo abierto actual · todas las fechas</strong><p>Incluye las facturas anteriores al período elegido. Registrar un pago actualiza el gasto y reduce el saldo pendiente en una sola operación.</p></div>
      {!pending.length ? <div className={styles.empty}><h3>{incomplete ? "No hay facturas disponibles en esta lectura" : pendingFilter === "overdue" ? "No hay facturas vencidas con estos filtros" : "No hay facturas pendientes con estos filtros"}</h3><p>{incomplete ? "Una lectura parcial no confirma que todo esté pagado. Actualiza los registros." : "Las compras que aún no has pagado se registran con la opción «Por pagar»."}</p></div>
        : <ul className={styles.records}>{pending.slice(start, start + PAGE_SIZE).map(row => <li key={row.id} className={styles.record}>
          <div className={styles.recordDate}><span>Vence {dateLabel(row.dueDate)}</span><small className={row.overdue ? styles.overdue : ""}>{row.overdue ? "Vencida" : row.paidCents ? "Pago parcial" : "Pendiente"}</small></div>
          <div className={styles.recordDescription}><strong>{row.supplier}</strong><span>{row.description}{row.reference ? " · " + row.reference : ""}</span><div className={styles.tags}><span>{row.categoryLabel}</span></div><small>Total {fmtCents(row.amountCents)} · registrado {fmtCents(row.paidCents)}</small></div>
          <div className={styles.pendingAmount}><strong>{fmtCents(row.balanceCents)}</strong><small>por pagar</small></div>
          <div className={styles.recordActions}><button className="btn btn-primary" disabled={busy} onClick={() => open({ type: "settle", bill: row.bill })}>Registrar pago</button>{row.receiptUrl && <ReceiptLink url={row.receiptUrl} />}{!row.paidCents && <button className={styles.textButton} disabled={busy} onClick={() => open({ type: "cancel", bill: row.bill })}>Anular pendiente</button>}</div>
        </li>)}</ul>}
    </>}
    {report && view !== "summary" && (view === "pending" || validPeriod) && list.length > PAGE_SIZE && <nav className={styles.pagination} aria-label="Páginas de gastos"><button className="btn" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Anterior</button><span>{currentPage} de {totalPages} · {list.length} resultados</span><button className="btn" disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)}>Siguiente</button></nav>}
    {report && validPeriod && view === "summary" && <div className={styles.summary}>
      {incomplete && <p className={styles.warning}>Desglose parcial de los registros disponibles; no representa el total del período.</p>}
      <Breakdown title="En qué se gasta" items={report.categories} empty="Aún no hay gastos en este período." />
      <Breakdown title="Por proveedor" items={report.suppliers} empty="Los proveedores aparecerán al registrar gastos." />
      <section className={styles.card}><h3>Evolución mensual</h3><p className={styles.muted}>Importes netos dentro del período seleccionado. Un mes parcial solo incluye esas fechas.</p><ul className={styles.months}>{report.months.map(month => <li key={month.month}><span>{new Date(month.month + "-01T12:00:00Z").toLocaleDateString("es", { month: "long", year: "numeric", timeZone: "UTC" })}</span><strong>{fmtCents(month.amountCents)}</strong><small>{month.count} movimientos</small></li>)}</ul></section>
      <section className={styles.card}><h3>Cómo leer estos números</h3><p>Los gastos incluyen las comisiones registradas y los ajustes. Las facturas por pagar son un saldo separado; no se suman de nuevo al registrar un pago.</p><p>Una compra de ingredientes o envases alimenta también el cálculo de recetas. Vincularla a un producto no registra otro gasto.</p><p>Las compras de equipos, las transferencias y los retiros del dueño tienen su lugar en el libro; no se cuentan aquí como gasto corriente.</p>{onCosts && <button className="btn" onClick={onCosts}>Ver recetas y costos</button>}{onSales && <button className="btn" onClick={onSales}>Ver ventas</button>}</section>
    </div>}
    <details className={styles.tools}><summary>Herramientas contables</summary><p className={styles.muted}>Para configurar cuentas, registrar equipos, importar movimientos o revisar el libro completo.</p><div className={styles.actions}><button className="btn" disabled={busy} onClick={() => open({ type: "account" })}>Nueva cuenta o categoría</button><button className="btn" disabled={busy} onClick={() => open({ type: "entry", kind: "asset" })}>Registrar equipo</button><button className="btn" disabled={busy || !!demoData} onClick={() => void load(true)}>Importar cobros y gastos anteriores</button><button className="btn" onClick={() => setAdvanced(true)}>Abrir libro y cuentas</button></div></details>
    <Sheet open={!!dialog} onClose={close} title={dialog ? titles[dialog.type] : "Gastos"}>
      <div className={styles.workspace + " " + styles.dialog}>
        {error && <p role="alert" className={styles.warning}>{error}</p>}
        {dialog?.type === "expense" ? <ExpenseForm key="expense" data={data} run={run} busy={busy} demo={!!demoData} onBusyChange={onDialogBusy} onDone={() => setDialog(null)} />
          : dialog?.type === "cancel" ? <CancelPending key={dialog.bill.id} bill={dialog.bill} run={run} busy={busy} onDone={() => setDialog(null)} />
          : dialog && <DialogContent key={dialogKey} dialog={dialog} data={data} run={run} onCorrect={correctInvoice} busy={busy} demo={!!demoData} onBusyChange={onDialogBusy} onDone={() => setDialog(null)} onRefresh={() => void load()} />}
      </div>
    </Sheet>
  </section>;
}
