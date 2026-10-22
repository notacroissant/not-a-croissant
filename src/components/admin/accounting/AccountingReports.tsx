"use client";

import type { AccountingData } from "@/lib/accounting";
import type { LedgerReport } from "./workspaceTypes";
import type { Dialog } from "./workspaceTypes";
import { fmtCents } from "@/lib/format";
import { dateLabel } from "./workspaceFormat";
import styles from "./accounting.module.css";
import type { ReactNode } from "react";
import { ACCOUNT_TYPES, ledgerCsv } from "@/lib/accounting";
import { MoneyRow } from "./WorkspaceFields";
import { downloadLedgerCsv } from "./downloadLedgerCsv";

export function AccountingReports({
  data,
  report,
  from,
  to,
  salesAnalytics,
  setDialog,
  onAccount,
}: {
  data: AccountingData;
  report: LedgerReport;
  from: string;
  to: string;
  salesAnalytics?: ReactNode;
  setDialog: (dialog: Dialog) => void;
  onAccount: (id: string) => void;
}) {
  return (
    <>
      <div className={styles.toolbar}>
        <p className={styles.caption}>
          Informes del libro registrado · {dateLabel(from)} a {dateLabel(to)}
        </p>
        <button
          className="btn"
          onClick={() =>
            downloadLedgerCsv(
              `NOT-diario-${from}-${to}.csv`,
              ledgerCsv(data.accounts, report.period),
            )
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
          <MoneyRow
            name="Capital y resultados acumulados"
            value={report.equity}
            total
          />
          <p className={report.balanced ? styles.success : styles.warning}>
            {report.balanced
              ? "El balance cuadra: activos = deudas + capital."
              : "Hay una diferencia en el balance. Revisa los asientos."}
          </p>
          <h3>Movimiento de efectivo</h3>
          <MoneyRow
            name="Entradas a caja, bancos y Stripe"
            value={report.cashIn}
          />
          <MoneyRow
            name="Salidas de caja, bancos y Stripe"
            value={report.cashOut}
          />
          <MoneyRow
            name="Cambio neto"
            value={report.cashIn - report.cashOut}
            total
          />
          <p className={styles.caption}>
            Excluye saldos iniciales y transferencias entre esas cuentas.
            Incluye aportes, retiros y préstamos.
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
                          onAccount(a.id);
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
            Estadísticas de la tienda y seguimiento de depósitos. Los informes
            contables de arriba incluyen también los demás movimientos
            registrados.
          </p>
          <div className={styles.queue}>{salesAnalytics}</div>
        </details>
      )}
      <section className={styles.card}>
        <div className={styles.cardTitle}>
          <h3>Cierre de períodos</h3>
          <button className="btn" onClick={() => setDialog({ type: "close" })}>
            {data.config.closedThrough
              ? "Gestionar cierre"
              : "Cerrar un período"}
          </button>
        </div>
        <p className={styles.caption}>
          Un período cerrado bloquea cambios en sus asientos. Si después cambia
          un cobro de ese período, aparecerá un aviso para revisarlo. El libro
          registra movimientos; no calcula declaraciones fiscales,
          depreciaciones ni nóminas.
        </p>
      </section>
    </>
  );
}
