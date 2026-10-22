"use client";

import type { AccountingData } from "@/lib/accounting";
import type { LedgerReport } from "./workspaceTypes";
import type { Mutation, Dialog, AccountingView } from "./workspaceTypes";
import { fmtCents } from "@/lib/format";
import { dateLabel } from "./workspaceFormat";
import styles from "./accounting.module.css";
import { ACCOUNT_TYPES } from "@/lib/accounting";
import { Metric } from "./WorkspaceFields";

export function AccountingSummary({
  data,
  report,
  from,
  to,
  due,
  receivable,
  busy,
  run,
  setDialog,
  go,
  onReviewUnassigned,
}: {
  data: AccountingData;
  report: LedgerReport;
  from: string;
  to: string;
  due: number;
  receivable: number;
  busy: boolean;
  run: Mutation;
  setDialog: (dialog: Dialog) => void;
  go: (view: AccountingView) => void;
  onReviewUnassigned: () => void;
}) {
  return (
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
        El resultado incluye lo registrado desde {dateLabel(from)} hasta{" "}
        {dateLabel(to)}. Los aportes, retiros, préstamos y transferencias no son
        ingresos ni gastos.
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
            Saldos abiertos actuales. Se incorporan al resultado cuando
            registras el cobro o pago.
          </p>
        </section>
        <section className={styles.card}>
          <h3>Registrar movimiento</h3>
          <div className={styles.quick}>
            <button
              onClick={() => setDialog({ type: "entry", kind: "expense" })}
            >
              − Gasto
            </button>
            <button
              onClick={() => setDialog({ type: "entry", kind: "income" })}
            >
              + Ingreso
            </button>
            <button
              onClick={() => setDialog({ type: "entry", kind: "transfer" })}
            >
              ↔ Transferencia
            </button>
            <button onClick={() => setDialog({ type: "bill" })}>
              Cuenta pendiente
            </button>
          </div>
          <p className={styles.caption}>
            Los pedidos y cobros de Stripe se importan. Registra aquí los demás
            movimientos.
          </p>
        </section>
      </div>
      <section className={styles.card}>
        <div className={styles.cardTitle}>
          <h3>Cuentas</h3>
          <button
            className={styles.link}
            onClick={() => setDialog({ type: "account" })}
          >
            + Añadir cuenta
          </button>
        </div>
        <p className={styles.caption}>
          Saldo del libro al {dateLabel(to)}. La conciliación con tu extracto
          permite comprobarlo frente al banco.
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
            {dateLabel(data.config.startDate)}. Una corrección posterior se
            registra mediante un asiento manual.
          </p>
          <form
            className={styles.period}
            onSubmit={async (e) => {
              e.preventDefault();
              const fields = new FormData(e.currentTarget);
              await run({
                action: "config",
                startDate: fields.get("startDate"),
              });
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
                      {["asset", "liability"].includes(a.type) &&
                        !a.openingRecorded && (
                          <button
                            className={styles.link}
                            onClick={() =>
                              setDialog({ type: "opening", account: a })
                            }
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
            Estos avisos impiden cerrar períodos para no dar por completos
            saldos que faltan comprobar.
          </p>
          {data.issues.slice(0, 12).map((i) => (
            <div className={styles.issue} key={i.id}>
              <span>{i.message}</span>
              {i.orderId ? (
                <a
                  href={`/app/admin?s=pedidos&q=${encodeURIComponent(i.orderId)}`}
                >
                  Ver pedidos →
                </a>
              ) : (
                <button
                  className={styles.link}
                  onClick={() => {
                    onReviewUnassigned();
                  }}
                >
                  Revisar movimientos →
                </button>
              )}
            </div>
          ))}
          {data.issues.length > 12 && (
            <p>
              {data.issues.length - 12} avisos más. Los movimientos por
              clasificar están en el libro.
            </p>
          )}
        </section>
      )}
    </>
  );
}
