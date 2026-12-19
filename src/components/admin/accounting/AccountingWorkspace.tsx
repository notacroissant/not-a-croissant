"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Sheet from "@/components/ui/Sheet";
import {
  ledgerCsv,
  ledgerReport,
  ledgerToday,
  validLedgerDate,
  type AccountingData,
} from "@/lib/accounting";
import styles from "./accounting.module.css";
import IngredientCosts from "./IngredientCosts";
import InvoiceCapture from "./InvoiceCapture";
import type { AccountingView, CorrectInvoice, Dialog } from "./workspaceTypes";
import { dateLabel, normalized } from "./workspaceFormat";
import { DialogContent } from "./AccountingDialog";

import { AccountingSummary } from "./AccountingSummary";
import { AccountingMovements } from "./AccountingMovements";
import { AccountingPending } from "./AccountingPending";
import { AccountingReports } from "./AccountingReports";
import { useAccountingData } from "./useAccountingData";
import { downloadLedgerCsv } from "./downloadLedgerCsv";

export type { AccountingView } from "./workspaceTypes";
const views: { id: AccountingView; title: string }[] = [
  { id: "summary", title: "Resumen" },
  { id: "movements", title: "Movimientos" },
  { id: "pending", title: "Por cobrar y pagar" },
  { id: "reports", title: "Informes" },
];

export default function AccountingWorkspace({
  view = "summary",
  onView,
  paymentQueue,
  salesAnalytics,
  legacyExpenses,
  demoData,
  costsOnly = false,
  pauseAutoSync = false,
}: {
  view?: AccountingView;
  onView?: (v: AccountingView) => void;
  paymentQueue?: ReactNode;
  salesAnalytics?: ReactNode;
  legacyExpenses?: (onChanged: () => void) => ReactNode;
  demoData?: AccountingData;
  costsOnly?: boolean;
  pauseAutoSync?: boolean;
}) {
  const dialogBusy = useRef(false);
  const onDialogBusy = useCallback((value: boolean) => { dialogBusy.current = value; }, []);
  const { data, busy, error, notice, initialized, load, run, setError } =
    useAccountingData(demoData, costsOnly || pauseAutoSync);
  const [localView, setLocalView] = useState(view);
  const [from, setFrom] = useState(`${ledgerToday().slice(0, 7)}-01`),
    [to, setTo] = useState(ledgerToday()),
    [query, setQuery] = useState(""),
    [accountId, setAccountId] = useState(""),
    [origin, setOrigin] = useState(""),
    [reconcile, setReconcile] = useState(false),
    [page, setPage] = useState(1),
    [dialog, setDialog] = useState<Dialog | null>(null);
  const active = onView ? view : localView,
    go = (v: AccountingView) => {
      if (onView) onView(v);
      else setLocalView(v);
    };
  useEffect(() => {
    setPage(1);
  }, [query, accountId, origin, from, to]);
  useEffect(() => {
    if (active === "movements" && location.hash === "#conciliacion")
      setReconcile(true);
  }, [active]);
  const correctInvoice: CorrectInvoice = async (source, duplicateDraftId) => {
    await run(
      {
        action: "correct-invoice",
        sourceType: source.sourceType,
        id: source.sourceId,
        ...(duplicateDraftId ? { duplicateDraftId } : {}),
      },
      (next, id) => {
        const draft = next.invoiceDrafts?.find((d) => d.id === id);
        if (draft) setDialog({ type: "invoice", draft });
        else
          setError(
            "La corrección está preparada. Actualiza para abrir su borrador.",
          );
      },
    );
  };
  const report = useMemo(
    () => (data ? ledgerReport(data.accounts, data.entries, from, to) : null),
    [data, from, to],
  );
  const movements = useMemo(
    () =>
      report?.period.filter(
        (e) =>
          (!accountId || e.lines.some((l) => l.accountId === accountId)) &&
          (!origin || e.origin === origin) &&
          normalized(
            `${e.description} ${e.reference || ""} ${e.contact || ""}`,
          ).includes(normalized(query)),
      ) || [],
    [report, accountId, origin, query],
  );
  if (!data || !report)
    return (
      <div className={styles.workspace}>
        <p role="status">
          {error ||
            (costsOnly
              ? "Cargando recetas y costos…"
              : "Cargando tu contabilidad…")}
        </p>
        {error && (
          <button className="btn" onClick={() => void load()}>
            Volver a intentar
          </button>
        )}
      </div>
    );
  if (costsOnly)
    return (
      <div className={styles.workspace}>
        <div className={styles.actions}>
          <button className="btn" disabled={busy} onClick={() => void load()}>
            Actualizar compras
          </button>
          <button
            className="btn"
            onClick={() => setDialog({ type: "invoice" })}
          >
            Añadir compra de materiales
          </button>
        </div>
        <p className={styles.caption}>
          Las compras sirven para calcular el costo de tus productos. Se
          mantienen separadas del informe de ventas de la tienda.
        </p>
        {error && (
          <p role="alert" className={styles.warning}>
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className={styles.success}>
            {notice}
          </p>
        )}
        {!!data.invoiceDrafts?.length && (
          <details className={styles.details}>
            <summary>
              Compras pendientes de revisar · {data.invoiceDrafts.length}
            </summary>
            {data.invoiceDrafts.map((d) => (
              <div className={styles.issue} key={d.id}>
                <span>
                  {d.invoice.supplier || "Compra subida"} ·{" "}
                  {d.invoice.number || "Sin número"}
                </span>
                <button
                  className="btn"
                  onClick={() => setDialog({ type: "invoice", draft: d })}
                >
                  Revisar compra
                </button>
              </div>
            ))}
          </details>
        )}
        <IngredientCosts data={data} demo={!!demoData} />
        <Sheet
          open={dialog?.type === "invoice"}
          onClose={() => {
            if (!busy && !dialogBusy.current) setDialog(null);
          }}
          title="Compra para calcular costos"
        >
          {dialog?.type === "invoice" && (
            <InvoiceCapture
              key={dialog.draft?.id || "new"}
              data={data}
              onBusyChange={onDialogBusy}
              initialDraft={dialog.draft}
              demo={!!demoData}
              run={run}
              onCorrect={correctInvoice}
              onDone={() => {
                setDialog(null);
                void load();
              }}
              onRefresh={() => void load()}
            />
          )}
        </Sheet>
      </div>
    );
  const pendingIssues = data.issues.filter(issue => !issue.reviewedAt).length;
  const pendingBills = data.bills.filter(
      (b) => !b.cancelledAt && b.paidCents < b.amountCents,
    ),
    due = pendingBills
      .filter((b) => b.direction === "payable")
      .reduce((s, b) => s + b.amountCents - b.paidCents, 0),
    receivable =
      data.receivables.reduce((s, r) => s + r.amountCents, 0) +
      pendingBills
        .filter((b) => b.direction === "receivable")
        .reduce((s, b) => s + b.amountCents - b.paidCents, 0);
  const exportBook = () =>
    downloadLedgerCsv(
      `NOT-libro-${from}-${to}.csv`,
      ledgerCsv(data.accounts, movements),
    );
  return (
    <div className={styles.workspace}>
      {demoData && (
        <div className={styles.demo}>
          DEMOSTRACIÓN · Datos ficticios, sin conexión a las cuentas del
          negocio.
        </div>
      )}
      {!onView && (
        <nav className={styles.tabs} aria-label="Contabilidad">
          {views.map((v) => (
            <button
              key={v.id}
              aria-pressed={active === v.id}
              onClick={() => setLocalView(v.id)}
            >
              {v.title}
            </button>
          ))}
        </nav>
      )}
      <div className={styles.toolbar}>
        <div>
          <span className={styles.eyebrow}>LIBRO EN USD · NUEVA YORK</span>
          <p className={styles.caption}>
            Base de caja · ingresos y gastos al cobrar o pagar
          </p>
        </div>
        <button
          className="btn"
          disabled={busy || !!demoData}
          onClick={() => void load(true)}
        >
          {busy
            ? "Actualizando…"
            : initialized
              ? "Actualizar cobros"
              : "Importar cobros y gastos"}
        </button>
      </div>
      <div role="status" className={styles.caption}>
        {initialized
          ? `Última sincronización: ${new Date(data.config.lastSyncAt!).toLocaleString("es", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" })}.`
          : "Configura la fecha de inicio y los saldos de apertura en Cuentas. Después importa los cobros y gastos existentes."}{" "}
        {data.config.closedThrough &&
          `Cerrado hasta ${dateLabel(data.config.closedThrough)}.`}
      </div>
      {(!data.complete || data.config.lastSyncError) && (
        <div className={styles.warning}>
          {data.config.lastSyncError ||
            (initialized
              ? "La lectura está incompleta. Actualiza antes de usar estos totales para cerrar tus cuentas."
              : "El libro todavía no ha importado los cobros de la tienda.")}
        </div>
      )}
      {pendingIssues > 0 && (
        <div className={styles.warning}>
          {pendingIssues === 1 ? "Hay un movimiento por revisar." : `Hay ${pendingIssues} movimientos por revisar.`} Los saldos necesitan
          comprobación.{" "}
          <button className={styles.link} onClick={() => go("summary")}>
            Ver avisos →
          </button>
        </div>
      )}
      <button
        className="btn"
        onClick={() => setDialog({ type: "ingredients" })}
      >
        Ingredientes y costos
      </button>
      <section className={styles.invoiceBanner}>
        <div>
          <strong>Facturas de proveedores</strong>
          <p className={styles.caption}>
            Sube una foto o PDF y revisa los datos detectados antes de
            registrarlo.
          </p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => setDialog({ type: "invoice" })}
        >
          Subir factura
        </button>
      </section>
      {!!data.invoiceDrafts?.length && (
        <details className={styles.details} open>
          <summary>
            Facturas pendientes de revisar · {data.invoiceDrafts.length}
            {data.invoiceDrafts.length === 100 ? " o más" : ""}
          </summary>
          {data.invoiceDrafts.map((d) => (
            <div className={styles.issue} key={d.id}>
              <div>
                <strong>{d.invoice.supplier || "Factura subida"}</strong>
                <small>
                  {d.invoice.number || "Sin número"} ·{" "}
                  {d.status === "reading"
                    ? "Lectura en curso"
                    : d.status === "failed"
                      ? "Necesita revisión"
                      : "Lista para revisar"}
                </small>
              </div>
              <button
                className="btn"
                onClick={() => setDialog({ type: "invoice", draft: d })}
              >
                Revisar factura
              </button>
            </div>
          ))}
        </details>
      )}
      {error && (
        <div role="alert" className={styles.warning}>
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className={styles.success}>
          {notice}
        </div>
      )}
      {(active === "summary" ||
        active === "movements" ||
        active === "reports") && (
        <div className={styles.period}>
          <label>
            Desde
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => {
                if (validLedgerDate(e.target.value)) setFrom(e.target.value);
              }}
            />
          </label>
          <label>
            Hasta
            <input
              type="date"
              value={to}
              min={from}
              max={ledgerToday()}
              onChange={(e) => {
                if (validLedgerDate(e.target.value)) setTo(e.target.value);
              }}
            />
          </label>
          <button
            className="btn"
            onClick={() => {
              setFrom(`${ledgerToday().slice(0, 7)}-01`);
              setTo(ledgerToday());
            }}
          >
            Este mes
          </button>
          <button
            className="btn"
            onClick={() => {
              setFrom(data.config.startDate);
              setTo(ledgerToday());
            }}
          >
            Desde el inicio
          </button>
        </div>
      )}
      {from > to && (
        <p role="alert" className={styles.warning}>
          La fecha inicial debe ser anterior a la final.
        </p>
      )}
      {active === "summary" && (
        <AccountingSummary
          data={data}
          report={report}
          from={from}
          to={to}
          due={due}
          receivable={receivable}
          busy={busy}
          run={run}
          setDialog={setDialog}
          go={go}
          onReviewUnassigned={() => {
            go("movements");
            setQuery("");
            setAccountId("unassigned");
            setFrom(data.config.startDate);
            setTo(ledgerToday());
          }}
        />
      )}
      {active === "movements" && (
        <AccountingMovements
          data={data}
          movements={movements}
          reconcile={reconcile}
          setReconcile={setReconcile}
          query={query}
          setQuery={setQuery}
          accountId={accountId}
          setAccountId={setAccountId}
          origin={origin}
          setOrigin={setOrigin}
          page={page}
          setPage={setPage}
          setDialog={setDialog}
          exportBook={exportBook}
          run={run}
          busy={busy}
          legacyExpenses={legacyExpenses}
          onRefresh={() => void load(true)}
        />
      )}
      {active === "pending" && (
        <AccountingPending
          data={data}
          pendingBills={pendingBills}
          receivable={receivable}
          due={due}
          setDialog={setDialog}
          correctInvoice={correctInvoice}
          run={run}
          busy={busy}
          paymentQueue={paymentQueue}
        />
      )}
      {active === "reports" && (
        <AccountingReports
          data={data}
          report={report}
          from={from}
          to={to}
          salesAnalytics={salesAnalytics}
          setDialog={setDialog}
          onAccount={(id) => {
            go("movements");
            setAccountId(id);
            setQuery("");
            setReconcile(false);
          }}
        />
      )}
      <Sheet
        open={!!dialog}
        onClose={() => {
          if (!busy && !dialogBusy.current) {
            setDialog(null);
            setError("");
          }
        }}
        title={
          dialog?.type === "ingredients"
            ? "Ingredientes y costos"
            : dialog?.type === "invoice"
              ? "Leer y registrar factura"
              : dialog?.type === "detail"
                ? "Detalle del movimiento"
                : dialog?.type === "entry"
                  ? "Registrar movimiento"
                  : dialog?.type === "import"
                    ? "Importar extracto CSV"
                    : dialog?.type === "bill"
                      ? "Nueva cuenta pendiente"
                      : dialog?.type === "settle"
                        ? "Registrar pago o cobro"
                        : dialog?.type === "opening"
                          ? "Saldo inicial"
                          : dialog?.type === "close"
                            ? "Cerrar o reabrir períodos"
                            : "Añadir cuenta"
        }
      >
        <div className={styles.workspace}>
          {error && (
            <p role="alert" className={styles.warning}>
              {error}
            </p>
          )}
          {dialog && (
            <DialogContent
              key={
                dialog.type +
                ("draft" in dialog
                  ? dialog.draft?.id || "new"
                  : "entry" in dialog
                    ? dialog.entry.id
                    : "bill" in dialog
                      ? dialog.bill.id
                      : "account" in dialog
                        ? dialog.account.id
                        : "")
              }
              dialog={dialog}
              onBusyChange={onDialogBusy}
              data={data}
              run={run}
              onCorrect={correctInvoice}
              busy={busy}
              demo={!!demoData}
              onRefresh={() => void load()}
              onDone={() => setDialog(null)}
            />
          )}
        </div>
      </Sheet>
    </div>
  );
}
