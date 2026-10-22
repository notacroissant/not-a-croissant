"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAuth } from "@/context/AuthContext";
import Sheet from "@/components/ui/Sheet";
import { fmtCents } from "@/lib/format";
import {
  ACCOUNT_TYPES,
  entryAmount,
  entryMovement,
  ledgerCsv,
  ledgerReport,
  ledgerToday,
  validLedgerDate,
  type AccountingData,
} from "@/lib/accounting";
import styles from "./accounting.module.css";
import IngredientCosts from "./IngredientCosts";
import InvoiceCapture from "./InvoiceCapture";
import type { AccountingView, Mutation, CorrectInvoice, Dialog } from "./workspaceTypes";
import { dateLabel, normalized, originLabel } from "./workspaceFormat";
import { Metric, MoneyRow, Empty, AccountSelect } from "./WorkspaceFields";
import { Bills } from "./Bills";
import { Reconciliation } from "./Reconciliation";
import { DialogContent } from "./AccountingDialog";

export type { AccountingView } from "./workspaceTypes";
const views: { id: AccountingView; title: string }[] = [
  { id: "summary", title: "Resumen" },
  { id: "movements", title: "Movimientos" },
  { id: "pending", title: "Por cobrar y pagar" },
  { id: "reports", title: "Informes" },
];

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function AccountingWorkspace({
  view = "summary",
  onView,
  paymentQueue,
  salesAnalytics,
  legacyExpenses,
  demoData,
  costsOnly = false,
}: {
  view?: AccountingView;
  onView?: (v: AccountingView) => void;
  paymentQueue?: ReactNode;
  salesAnalytics?: ReactNode;
  legacyExpenses?: (onChanged: () => void) => ReactNode;
  demoData?: AccountingData;
  costsOnly?: boolean;
}) {
  const { user } = useAuth();
  const [data, setData] = useState<AccountingData | null>(demoData || null),
    [localView, setLocalView] = useState(view),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [from, setFrom] = useState(`${ledgerToday().slice(0, 7)}-01`),
    [to, setTo] = useState(ledgerToday()),
    [query, setQuery] = useState(""),
    [accountId, setAccountId] = useState(""),
    [origin, setOrigin] = useState(""),
    [reconcile, setReconcile] = useState(false),
    [page, setPage] = useState(1),
    [dialog, setDialog] = useState<Dialog | null>(null);
  const lock = useRef(false),
    attempt = useRef<{ serialized: string; id: string } | null>(null);
  const active = onView ? view : localView,
    go = (v: AccountingView) => {
      if (onView) onView(v);
      else setLocalView(v);
    };
  const api = useCallback(
    async (body?: Record<string, unknown>) => {
      if (!user) throw new Error("Inicia sesión para ver la contabilidad.");
      const res = await fetch("/api/admin/accounting", {
        method: body ? "POST" : "GET",
        headers: {
          Authorization: `Bearer ${await user.getIdToken()}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "No se pudo completar la operación.");
      return result;
    },
    [user],
  );
  const load = useCallback(
    async (sync = false) => {
      if (demoData || lock.current) return;
      lock.current = true;
      setBusy(true);
      try {
        const next: AccountingData = await api(sync ? { action: "sync" } : undefined);
        setData(next);
        setError("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo actualizar.");
      } finally {
        lock.current = false;
        setBusy(false);
      }
    },
    [api, demoData],
  );
  useEffect(() => {
    if (user && !demoData) void load();
  }, [user, load, demoData]);
  const initialized = !!data?.config.lastSyncAt;
  useEffect(() => {
    if (!initialized || demoData || costsOnly) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, 120_000);
    return () => clearInterval(timer);
  }, [initialized, load, demoData, costsOnly]);
  useEffect(() => {
    setPage(1);
  }, [query, accountId, origin, from, to]);
  useEffect(() => {
    if (active === "movements" && location.hash === "#conciliacion") setReconcile(true);
  }, [active]);
  const run: Mutation = async (body, onSaved) => {
    if (demoData) {
      setError("Esta vista usa datos ficticios. Registra movimientos desde tu panel privado.");
      return false;
    }
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const serialized = JSON.stringify(body);
    if (attempt.current?.serialized !== serialized)
      attempt.current = { serialized, id: crypto.randomUUID() };
    try {
      const saved = await api({ ...body, requestId: attempt.current.id });
      attempt.current = null;
      setNotice(
        body.action === "correct-invoice"
          ? "Borrador de corrección preparado. Revisa los datos antes de guardarlo."
          : saved.preservedCostLinks !== undefined
            ? `Factura corregida. Se conservaron ${saved.preservedCostLinks} vínculos de costos.${saved.costLinksToReview ? ` Revisa ${saved.costLinksToReview} vínculos de ingredientes o envases que cambiaron.` : ""}`
            : "Guardado en el libro.",
      );
      try {
        const next: AccountingData = await api();
        setData(next);
        onSaved?.(next, saved.id);
      } catch {
        setError("El movimiento se guardó. Pulsa Actualizar para leer el saldo más reciente.");
      }
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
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
        else setError("La corrección está preparada. Actualiza para abrir su borrador.");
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
          normalized(`${e.description} ${e.reference || ""} ${e.contact || ""}`).includes(
            normalized(query),
          ),
      ) || [],
    [report, accountId, origin, query],
  );
  if (!data || !report)
    return (
      <div className={styles.workspace}>
        <p role="status">
          {error || (costsOnly ? "Cargando recetas y costos…" : "Cargando tu contabilidad…")}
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
          <button className="btn" onClick={() => setDialog({ type: "invoice" })}>
            Añadir compra de materiales
          </button>
        </div>
        <p className={styles.caption}>
          Las compras sirven para calcular el costo de tus productos. Se mantienen separadas del
          informe de ventas de la tienda.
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
            <summary>Compras pendientes de revisar · {data.invoiceDrafts.length}</summary>
            {data.invoiceDrafts.map((d) => (
              <div className={styles.issue} key={d.id}>
                <span>
                  {d.invoice.supplier || "Compra subida"} · {d.invoice.number || "Sin número"}
                </span>
                <button className="btn" onClick={() => setDialog({ type: "invoice", draft: d })}>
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
            if (!busy) setDialog(null);
          }}
          title="Compra para calcular costos"
        >
          {dialog?.type === "invoice" && (
            <InvoiceCapture
              key={dialog.draft?.id || "new"}
              data={data}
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
  const pendingBills = data.bills.filter((b) => !b.cancelledAt && b.paidCents < b.amountCents),
    due = pendingBills
      .filter((b) => b.direction === "payable")
      .reduce((s, b) => s + b.amountCents - b.paidCents, 0),
    receivable =
      data.receivables.reduce((s, r) => s + r.amountCents, 0) +
      pendingBills
        .filter((b) => b.direction === "receivable")
        .reduce((s, b) => s + b.amountCents - b.paidCents, 0);
  const exportBook = () =>
    download(`NOT-libro-${from}-${to}.csv`, ledgerCsv(data.accounts, movements));
  return (
    <div className={styles.workspace}>
      {demoData && (
        <div className={styles.demo}>
          DEMOSTRACIÓN · Datos ficticios, sin conexión a las cuentas del negocio.
        </div>
      )}
      {!onView && (
        <nav className={styles.tabs} aria-label="Contabilidad">
          {views.map((v) => (
            <button key={v.id} aria-pressed={active === v.id} onClick={() => setLocalView(v.id)}>
              {v.title}
            </button>
          ))}
        </nav>
      )}
      <div className={styles.toolbar}>
        <div>
          <span className={styles.eyebrow}>LIBRO EN USD · NUEVA YORK</span>
          <p className={styles.caption}>Base de caja · ingresos y gastos al cobrar o pagar</p>
        </div>
        <button className="btn" disabled={busy || !!demoData} onClick={() => void load(true)}>
          {busy ? "Actualizando…" : initialized ? "Actualizar cobros" : "Importar cobros y gastos"}
        </button>
      </div>
      <div role="status" className={styles.caption}>
        {initialized
          ? `Última sincronización: ${new Date(data.config.lastSyncAt!).toLocaleString("es", { timeZone: "America/New_York", dateStyle: "short", timeStyle: "short" })}.`
          : "Configura la fecha de inicio y los saldos de apertura en Cuentas. Después importa los cobros y gastos existentes."}{" "}
        {data.config.closedThrough && `Cerrado hasta ${dateLabel(data.config.closedThrough)}.`}
      </div>
      {(!data.complete || data.config.lastSyncError) && (
        <div className={styles.warning}>
          {data.config.lastSyncError ||
            (initialized
              ? "La lectura está incompleta. Actualiza antes de usar estos totales para cerrar tus cuentas."
              : "El libro todavía no ha importado los cobros de la tienda.")}
        </div>
      )}
      {data.issues.length > 0 && (
        <div className={styles.warning}>
          Hay {data.issues.length} movimientos por revisar. Los saldos necesitan comprobación.{" "}
          <button className={styles.link} onClick={() => go("summary")}>
            Ver avisos →
          </button>
        </div>
      )}
      <button className="btn" onClick={() => setDialog({ type: "ingredients" })}>
        Ingredientes y costos
      </button>
      <section className={styles.invoiceBanner}>
        <div>
          <strong>Facturas de proveedores</strong>
          <p className={styles.caption}>
            Sube una foto o PDF y revisa los datos detectados antes de registrarlo.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setDialog({ type: "invoice" })}>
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
              <button className="btn" onClick={() => setDialog({ type: "invoice", draft: d })}>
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
      {(active === "summary" || active === "movements" || active === "reports") && (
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
        <>
          <div className={styles.metrics}>
            <Metric
              title="Ingresos netos"
              value={report.income}
              detail="Cobros + propinas − devoluciones"
            />
            <Metric
              title="Gastos registrados"
              value={report.expenses}
              detail="Incluye comisiones reales de Stripe"
            />
            <Metric
              title="Resultado registrado"
              value={report.result}
              detail="Ingresos menos gastos del período"
              dark
            />
          </div>
          <p className={styles.caption}>
            El resultado incluye lo registrado desde {dateLabel(from)} hasta {dateLabel(to)}. Los
            aportes, retiros, préstamos y transferencias no son ingresos ni gastos.
          </p>
          <div className={styles.split}>
            <section className={styles.card}>
              <div className={styles.cardTitle}>
                <h3>Lo pendiente</h3>
                <button className={styles.link} onClick={() => go("pending")}>
                  Ver detalle →
                </button>
              </div>
              <div className={styles.moneyRow}>
                <span>Por cobrar</span>
                <strong>{fmtCents(receivable)}</strong>
              </div>
              <div className={styles.moneyRow}>
                <span>Por pagar a proveedores y otros</span>
                <strong>{fmtCents(due)}</strong>
              </div>
              <p className={styles.caption}>
                Saldos abiertos actuales. Se incorporan al resultado cuando registras el cobro o
                pago.
              </p>
            </section>
            <section className={styles.card}>
              <h3>Registrar movimiento</h3>
              <div className={styles.quick}>
                <button onClick={() => setDialog({ type: "entry", kind: "expense" })}>
                  − Gasto
                </button>
                <button onClick={() => setDialog({ type: "entry", kind: "income" })}>
                  + Ingreso
                </button>
                <button onClick={() => setDialog({ type: "entry", kind: "transfer" })}>
                  ↔ Transferencia
                </button>
                <button onClick={() => setDialog({ type: "bill" })}>Cuenta pendiente</button>
              </div>
              <p className={styles.caption}>
                Los pedidos y cobros de Stripe se importan. Registra aquí los demás movimientos.
              </p>
            </section>
          </div>
          <section className={styles.card}>
            <div className={styles.cardTitle}>
              <h3>Cuentas</h3>
              <button className={styles.link} onClick={() => setDialog({ type: "account" })}>
                + Añadir cuenta
              </button>
            </div>
            <p className={styles.caption}>
              Saldo del libro al {dateLabel(to)}. La conciliación con tu extracto permite
              comprobarlo frente al banco.
            </p>
            <div className={styles.accountGrid}>
              {report.balances
                .filter((a) => a.money)
                .map((a) => (
                  <div className={styles.accountCard} key={a.id}>
                    <span>{a.name}</span>
                    <strong>{fmtCents(a.balance)}</strong>
                    {!a.openingRecorded ? (
                      <button
                        className={styles.link}
                        onClick={() => setDialog({ type: "opening", account: a })}
                      >
                        Registrar saldo inicial →
                      </button>
                    ) : (
                      <small>Saldo inicial registrado</small>
                    )}
                  </div>
                ))}
            </div>
            <details className={styles.details}>
              <summary>Plan de cuentas y fecha de inicio</summary>
              <p className={styles.caption}>
                Los saldos iniciales representan lo que había al comenzar el día{" "}
                {dateLabel(data.config.startDate)}. Una corrección posterior se registra mediante un
                asiento manual.
              </p>
              <form
                className={styles.period}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const fields = new FormData(e.currentTarget);
                  await run({ action: "config", startDate: fields.get("startDate") });
                }}
              >
                <label>
                  Inicio del libro
                  <input
                    name="startDate"
                    type="date"
                    defaultValue={data.config.startDate}
                    disabled={busy || data.entries.length > 0}
                  />
                </label>
                <button className="btn" disabled={busy || data.entries.length > 0}>
                  Guardar inicio
                </button>
              </form>
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Código</th>
                      <th>Cuenta</th>
                      <th>Tipo</th>
                      <th>Saldo</th>
                      <th>Apertura</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.balances.map((a) => (
                      <tr key={a.id}>
                        <td>{a.code}</td>
                        <td>{a.name}</td>
                        <td>{ACCOUNT_TYPES[a.type]}</td>
                        <td className={styles.number}>{fmtCents(a.balance)}</td>
                        <td>
                          {["asset", "liability"].includes(a.type) && !a.openingRecorded && (
                            <button
                              className={styles.link}
                              onClick={() => setDialog({ type: "opening", account: a })}
                            >
                              Registrar
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>
          {!!data.issues.length && (
            <section className={styles.card}>
              <h3>Necesita revisión · {data.issues.length}</h3>
              <p className={styles.caption}>
                Estos avisos impiden cerrar períodos para no dar por completos saldos que faltan
                comprobar.
              </p>
              {data.issues.slice(0, 12).map((i) => (
                <div className={styles.issue} key={i.id}>
                  <span>{i.message}</span>
                  {i.orderId ? (
                    <a href={`/app/admin?s=pedidos&q=${encodeURIComponent(i.orderId)}`}>
                      Ver pedidos →
                    </a>
                  ) : (
                    <button
                      className={styles.link}
                      onClick={() => {
                        go("movements");
                        setQuery("");
                        setAccountId("unassigned");
                        setFrom(data.config.startDate);
                        setTo(ledgerToday());
                      }}
                    >
                      Revisar movimientos →
                    </button>
                  )}
                </div>
              ))}
              {data.issues.length > 12 && (
                <p>
                  {data.issues.length - 12} avisos más. Los movimientos por clasificar están en el
                  libro.
                </p>
              )}
            </section>
          )}
        </>
      )}
      {active === "movements" && (
        <>
          <div className={styles.toolbar}>
            <div className={styles.tabs}>
              <button aria-pressed={!reconcile} onClick={() => setReconcile(false)}>
                Libro de movimientos
              </button>
              <button aria-pressed={reconcile} onClick={() => setReconcile(true)}>
                Conciliar con el banco{" "}
                {data.statements.filter((r) => r.status === "pending").length || ""}
              </button>
            </div>
            <button
              className="btn btn-primary"
              onClick={() => setDialog({ type: "entry", kind: "expense" })}
            >
              + Registrar movimiento
            </button>
          </div>
          {!reconcile ? (
            <section className={styles.card}>
              <div className={styles.filters}>
                <label>
                  Buscar
                  <input
                    type="search"
                    value={query}
                    placeholder="Concepto, referencia o contacto"
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                <AccountSelect
                  accounts={data.accounts}
                  value={accountId}
                  onChange={setAccountId}
                  label="Cuenta"
                  all
                />
                <label>
                  Origen
                  <select value={origin} onChange={(e) => setOrigin(e.target.value)}>
                    <option value="">Todos</option>
                    {Object.entries(originLabel).map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className={styles.cardTitle}>
                <p>{movements.length} asientos · importes en USD</p>
                <button className={styles.link} disabled={!movements.length} onClick={exportBook}>
                  Descargar CSV
                </button>
              </div>
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Movimiento</th>
                      <th>Origen</th>
                      <th>{accountId ? "Movimiento en cuenta" : "Importe del asiento"}</th>
                      <th>Detalle</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.slice((page - 1) * 30, page * 30).map((e) => (
                      <tr
                        key={e.id}
                        className={e.reversedBy || e.reversalOf ? styles.mutedRow : undefined}
                      >
                        <td>{dateLabel(e.date)}</td>
                        <td>
                          <strong>{e.description}</strong>
                          <small>
                            {e.contact}
                            {e.reference ? ` · ${e.reference}` : ""}
                            {e.reversedBy ? " · Anulado" : e.reversalOf ? " · Anulación" : ""}
                          </small>
                        </td>
                        <td>
                          <span className={styles.badge}>{originLabel[e.origin]}</span>
                        </td>
                        <td className={styles.number}>
                          {fmtCents(accountId ? entryMovement(e, accountId) : entryAmount(e))}
                        </td>
                        <td>
                          <button
                            className={styles.link}
                            onClick={() => setDialog({ type: "detail", entry: e })}
                          >
                            Abrir →
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!movements.length && (
                <Empty
                  title="No hay movimientos en esta vista"
                  text="Prueba otro período o registra tu primer movimiento."
                />
              )}
              <div className={styles.toolbar}>
                <button className="btn" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  Anterior
                </button>
                <span className={styles.caption}>
                  Página {page} de {Math.max(1, Math.ceil(movements.length / 30))}
                </span>
                <button
                  className="btn"
                  disabled={page * 30 >= movements.length}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Siguiente
                </button>
              </div>
            </section>
          ) : (
            <Reconciliation
              data={data}
              run={run}
              busy={busy}
              onImport={() => setDialog({ type: "import" })}
              onCreate={(seed) =>
                setDialog({
                  type: "entry",
                  seed,
                  kind: seed.amountCents > 0 ? "income" : "expense",
                })
              }
            />
          )}
          {legacyExpenses && (
            <details className={styles.details}>
              <summary>Gastos cargados antes del libro contable</summary>
              <p className={styles.caption}>
                Revisa aquí los comprobantes y corrige gastos antiguos. Los nuevos gastos se
                registran en el libro de movimientos.
              </p>
              <div className={styles.queue}>{legacyExpenses(() => void load(true))}</div>
            </details>
          )}
        </>
      )}
      {active === "pending" && (
        <>
          <div className={styles.metrics}>
            <Metric
              title="Por cobrar"
              value={receivable}
              detail="Pedidos + otras cuentas abiertas"
            />
            <Metric title="Por pagar" value={due} detail="Facturas y compromisos registrados" />
            <Metric
              title="Vencido por pagar"
              value={pendingBills
                .filter((b) => b.direction === "payable" && b.dueDate < ledgerToday())
                .reduce((s, b) => s + b.amountCents - b.paidCents, 0)}
              detail="Vencimientos anteriores a hoy"
            />
          </div>
          <section className={styles.card}>
            <div className={styles.cardTitle}>
              <h3>Proveedores y otras cuentas</h3>
              <button className="btn btn-primary" onClick={() => setDialog({ type: "bill" })}>
                + Cuenta pendiente
              </button>
            </div>
            <p className={styles.caption}>
              Usa esta lista para facturas de proveedores y cobros que no sean pedidos de la tienda.
              Permite registrar pagos parciales. Para corregir una factura, anúlala y ábrela desde
              el filtro Anuladas.
            </p>
            {!data.bills.length ? (
              <Empty
                title="Todo despejado"
                text="Añade una factura o un compromiso para seguir su vencimiento."
              />
            ) : (
              <Bills
                data={data}
                onCorrect={correctInvoice}
                onSettle={(bill) => setDialog({ type: "settle", bill })}
                run={run}
                busy={busy}
              />
            )}
          </section>
          <section className={styles.card}>
            <h3>Pedidos por cobrar · {data.receivables.length}</h3>
            <p className={styles.caption}>
              Una diferencia de un pedido pagado se cuenta una sola vez.
            </p>
            {data.receivables.length ? (
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      <th>Pedido</th>
                      <th>Cliente</th>
                      <th>Estado</th>
                      <th>Pendiente</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.receivables.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <a href={`/app/admin?s=pedidos&q=${encodeURIComponent(r.orderNum)}`}>
                            {r.orderNum}
                          </a>
                        </td>
                        <td>{r.customer}</td>
                        <td>{r.status}</td>
                        <td className={styles.number}>{fmtCents(r.amountCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No hay pedidos pendientes de cobro.</p>
            )}
          </section>
          {paymentQueue && (
            <details className={styles.details}>
              <summary>Revisar comprobantes Zelle y facturas de Stripe</summary>
              <div className={styles.queue}>{paymentQueue}</div>
            </details>
          )}
        </>
      )}
      {active === "reports" && (
        <>
          <div className={styles.toolbar}>
            <p className={styles.caption}>
              Informes del libro registrado · {dateLabel(from)} a {dateLabel(to)}
            </p>
            <button
              className="btn"
              onClick={() =>
                download(`NOT-diario-${from}-${to}.csv`, ledgerCsv(data.accounts, report.period))
              }
            >
              Exportar libro para contaduría
            </button>
          </div>
          <div className={styles.split}>
            <section className={styles.card}>
              <h3>Ingresos y gastos</h3>
              {report.balances
                .filter((a) => a.type === "income" && a.movement)
                .map((a) => (
                  <MoneyRow key={a.id} name={a.name} value={-a.movement} />
                ))}
              <MoneyRow name="Ingresos netos" value={report.income} total />
              {report.balances
                .filter((a) => a.type === "expense" && a.movement)
                .map((a) => (
                  <MoneyRow key={a.id} name={a.name} value={a.movement} />
                ))}
              <MoneyRow name="Gastos registrados" value={report.expenses} total />
              <div className={styles.result}>
                <span>Resultado del período</span>
                <strong>{fmtCents(report.result)}</strong>
              </div>
            </section>
            <section className={styles.card}>
              <h3>Balance al {dateLabel(to)}</h3>
              <MoneyRow name="Activos" value={report.assets} total />
              <MoneyRow name="Deudas / pasivos" value={report.liabilities} total />
              <MoneyRow name="Capital y resultados acumulados" value={report.equity} total />
              <p className={report.balanced ? styles.success : styles.warning}>
                {report.balanced
                  ? "El balance cuadra: activos = deudas + capital."
                  : "Hay una diferencia en el balance. Revisa los asientos."}
              </p>
              <h3>Movimiento de efectivo</h3>
              <MoneyRow name="Entradas a caja, bancos y Stripe" value={report.cashIn} />
              <MoneyRow name="Salidas de caja, bancos y Stripe" value={report.cashOut} />
              <MoneyRow name="Cambio neto" value={report.cashIn - report.cashOut} total />
              <p className={styles.caption}>
                Excluye saldos iniciales y transferencias entre esas cuentas. Incluye aportes,
                retiros y préstamos.
              </p>
            </section>
          </div>
          <section className={styles.card}>
            <h3>Balance de comprobación y mayor</h3>
            <div className={styles.tableWrap}>
              <table>
                <thead>
                  <tr>
                    <th>Cuenta</th>
                    <th>Debe del período</th>
                    <th>Haber del período</th>
                    <th>Saldo acumulado</th>
                  </tr>
                </thead>
                <tbody>
                  {report.balances
                    .filter((a) => a.debit || a.credit || a.balance)
                    .map((a) => (
                      <tr key={a.id}>
                        <td>
                          <button
                            className={styles.link}
                            onClick={() => {
                              go("movements");
                              setAccountId(a.id);
                              setQuery("");
                              setReconcile(false);
                            }}
                          >
                            {a.code} · {a.name} →
                          </button>
                        </td>
                        <td className={styles.number}>{fmtCents(a.debit)}</td>
                        <td className={styles.number}>{fmtCents(a.credit)}</td>
                        <td className={styles.number}>
                          {fmtCents(a.balance)}
                          <small>{ACCOUNT_TYPES[a.type]}</small>
                        </td>
                      </tr>
                    ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th>Totales del período</th>
                    <th className={styles.number}>
                      {fmtCents(report.balances.reduce((s, a) => s + a.debit, 0))}
                    </th>
                    <th className={styles.number}>
                      {fmtCents(report.balances.reduce((s, a) => s + a.credit, 0))}
                    </th>
                    <th />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
          {salesAnalytics && (
            <details className={styles.details}>
              <summary>Análisis de pedidos y depósitos de Stripe</summary>
              <p className={styles.caption}>
                Estadísticas de la tienda y seguimiento de depósitos. Los informes contables de
                arriba incluyen también los demás movimientos registrados.
              </p>
              <div className={styles.queue}>{salesAnalytics}</div>
            </details>
          )}
          <section className={styles.card}>
            <div className={styles.cardTitle}>
              <h3>Cierre de períodos</h3>
              <button className="btn" onClick={() => setDialog({ type: "close" })}>
                {data.config.closedThrough ? "Gestionar cierre" : "Cerrar un período"}
              </button>
            </div>
            <p className={styles.caption}>
              Un período cerrado bloquea cambios en sus asientos. Si después cambia un cobro de ese
              período, aparecerá un aviso para revisarlo. El libro registra movimientos; no calcula
              declaraciones fiscales, depreciaciones ni nóminas.
            </p>
          </section>
        </>
      )}
      <Sheet
        open={!!dialog}
        onClose={() => {
          if (!busy) {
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
