"use client";

import { useState } from "react";
import { fmtCents } from "@/lib/format";
import {
  statementCandidates,
  type AccountingData,
  type LedgerEntry,
  type StatementRow,
} from "@/lib/accounting";
import styles from "./accounting.module.css";
import type { Mutation } from "./workspaceTypes";
import { dateLabel } from "./workspaceFormat";
import { AccountSelect, Empty } from "./WorkspaceFields";

export function Reconciliation({
  data,
  run,
  busy,
  onImport,
  onCreate,
}: {
  data: AccountingData;
  run: Mutation;
  busy: boolean;
  onImport: () => void;
  onCreate: (r: StatementRow) => void;
}) {
  const [accountId, setAccountId] = useState("bank"),
    [status, setStatus] = useState("pending"),
    [limit, setLimit] = useState(30);
  const rows = data.statements.filter(
      (r) => r.accountId === accountId && (status === "all" || r.status === status),
    ),
    matchedIds = new Set(
      data.statements
        .filter((r) => r.accountId === accountId && r.status === "matched")
        .map((r) => r.entryId),
    );
  return (
    <section className={styles.card} id="conciliacion">
      <div className={styles.cardTitle}>
        <h3>Conciliar con el extracto</h3>
        <button className="btn" onClick={onImport}>
          Importar CSV
        </button>
      </div>
      <p className={styles.caption}>
        Compara los movimientos que exportaste de tu banco con los ya registrados. Una coincidencia
        de importe es una sugerencia: revisa la fecha y el concepto antes de conciliar. Importar no
        crea ingresos ni confirma pagos Zelle.
      </p>
      <div className={styles.filters}>
        <AccountSelect
          accounts={data.accounts.filter((a) => a.money)}
          value={accountId}
          onChange={(v) => {
            setAccountId(v);
            setLimit(30);
          }}
        />
        <label>
          Mostrar
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setLimit(30);
            }}
          >
            <option value="pending">Por conciliar</option>
            <option value="matched">Conciliados</option>
            <option value="all">Todos</option>
          </select>
        </label>
      </div>
      {!rows.length ? (
        <Empty
          title="No hay filas en esta vista"
          text="Importa un extracto CSV o cambia el filtro para ver lo conciliado."
        />
      ) : (
        <>
          {rows.slice(0, limit).map((row) => (
            <Statement
              key={row.id}
              row={row}
              candidates={statementCandidates(row, data.entries).filter(
                (e) => !matchedIds.has(e.id),
              )}
              run={run}
              busy={busy}
              onCreate={() => onCreate(row)}
            />
          ))}
          {limit < rows.length && (
            <button className="btn" onClick={() => setLimit((n) => n + 30)}>
              Mostrar 30 más
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Statement({
  row,
  candidates,
  run,
  busy,
  onCreate,
}: {
  row: StatementRow;
  candidates: LedgerEntry[];
  run: Mutation;
  busy: boolean;
  onCreate: () => void;
}) {
  const [selected, setSelected] = useState("");
  return (
    <div className={styles.statement}>
      <div className={styles.cardTitle}>
        <div>
          <strong>{row.description}</strong>
          <small>
            {dateLabel(row.date)} · {row.reference}
          </small>
        </div>
        <strong className={styles.number}>{fmtCents(row.amountCents)}</strong>
      </div>
      {row.duplicate && (
        <p className={styles.warning}>
          Posible fila repetida en otro extracto. Comprueba si es el mismo movimiento antes de
          usarla.
        </p>
      )}
      {row.status === "pending" ? (
        <>
          <label>
            Asiento con el mismo importe
            <select value={selected} onChange={(e) => setSelected(e.target.value)}>
              <option value="">Selecciona tras revisar el concepto</option>
              {candidates.map((e) => (
                <option key={e.id} value={e.id}>
                  {dateLabel(e.date)} · {e.description}
                </option>
              ))}
            </select>
          </label>
          {!candidates.length && (
            <p className={styles.caption}>
              No hay coincidencias en esta cuenta a 7 días de la fecha del extracto. Comprueba
              primero si falta sincronizar un cobro.
            </p>
          )}
          <div className={styles.actions}>
            <button
              className="btn btn-primary"
              disabled={busy || !selected}
              onClick={() => void run({ action: "match", id: row.id, entryId: selected })}
            >
              Conciliar
            </button>
            <button className="btn" disabled={busy} onClick={onCreate}>
              Registrar movimiento faltante
            </button>
            <button
              className={styles.link}
              disabled={busy}
              onClick={async () => {
                const reason = prompt(
                  "¿Por qué se excluye esta fila? Por ejemplo: duplicada o fuera del negocio.",
                );
                if (reason) await run({ action: "ignore", id: row.id, reason });
              }}
            >
              Excluir fila
            </button>
          </div>
        </>
      ) : (
        <div className={styles.actions}>
          <span className={styles.badge}>
            {row.status === "matched" ? "Conciliado" : "Excluido"}
          </span>
          <button
            className={styles.link}
            disabled={busy}
            onClick={() => void run({ action: "unmatch", id: row.id })}
          >
            Volver a revisar
          </button>
        </div>
      )}
    </div>
  );
}
