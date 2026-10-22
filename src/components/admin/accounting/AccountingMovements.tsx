"use client";

import type { AccountingData } from "@/lib/accounting";
import type { Mutation, Dialog } from "./workspaceTypes";
import { fmtCents } from "@/lib/format";
import { dateLabel } from "./workspaceFormat";
import styles from "./accounting.module.css";
import type { Dispatch, SetStateAction, ReactNode } from "react";
import { entryAmount, entryMovement, type LedgerEntry } from "@/lib/accounting";
import { AccountSelect, Empty } from "./WorkspaceFields";
import { originLabel } from "./workspaceFormat";
import { Reconciliation } from "./Reconciliation";

export function AccountingMovements({
  data,
  movements,
  reconcile,
  setReconcile,
  query,
  setQuery,
  accountId,
  setAccountId,
  origin,
  setOrigin,
  page,
  setPage,
  setDialog,
  exportBook,
  run,
  busy,
  legacyExpenses,
  onRefresh,
}: {
  data: AccountingData;
  movements: LedgerEntry[];
  reconcile: boolean;
  setReconcile: (value: boolean) => void;
  query: string;
  setQuery: (value: string) => void;
  accountId: string;
  setAccountId: (value: string) => void;
  origin: string;
  setOrigin: (value: string) => void;
  page: number;
  setPage: Dispatch<SetStateAction<number>>;
  setDialog: (dialog: Dialog) => void;
  exportBook: () => void;
  run: Mutation;
  busy: boolean;
  legacyExpenses?: (onChanged: () => void) => ReactNode;
  onRefresh: () => void;
}) {
  return (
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
              <select
                value={origin}
                onChange={(e) => setOrigin(e.target.value)}
              >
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
            <button
              className={styles.link}
              disabled={!movements.length}
              onClick={exportBook}
            >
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
                  <th>
                    {accountId ? "Movimiento en cuenta" : "Importe del asiento"}
                  </th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {movements.slice((page - 1) * 30, page * 30).map((e) => (
                  <tr
                    key={e.id}
                    className={
                      e.reversedBy || e.reversalOf ? styles.mutedRow : undefined
                    }
                  >
                    <td>{dateLabel(e.date)}</td>
                    <td>
                      <strong>{e.description}</strong>
                      <small>
                        {e.contact}
                        {e.reference ? ` · ${e.reference}` : ""}
                        {e.reversedBy
                          ? " · Anulado"
                          : e.reversalOf
                            ? " · Anulación"
                            : ""}
                      </small>
                    </td>
                    <td>
                      <span className={styles.badge}>
                        {originLabel[e.origin]}
                      </span>
                    </td>
                    <td className={styles.number}>
                      {fmtCents(
                        accountId
                          ? entryMovement(e, accountId)
                          : entryAmount(e),
                      )}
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
            <button
              className="btn"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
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
            Revisa aquí los comprobantes y corrige gastos antiguos. Los nuevos
            gastos se registran en el libro de movimientos.
          </p>
          <div className={styles.queue}>{legacyExpenses(onRefresh)}</div>
        </details>
      )}
    </>
  );
}
