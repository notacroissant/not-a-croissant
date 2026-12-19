"use client";

import type { AccountingData } from "@/lib/accounting";
import type { Mutation, Dialog, CorrectInvoice } from "./workspaceTypes";
import { fmtCents } from "@/lib/format";
import styles from "./accounting.module.css";
import type { ReactNode } from "react";
import { ledgerToday, type Bill } from "@/lib/accounting";
import { Metric, Empty } from "./WorkspaceFields";
import { Bills } from "./Bills";

export function AccountingPending({
  data,
  pendingBills,
  receivable,
  due,
  setDialog,
  correctInvoice,
  run,
  busy,
  paymentQueue,
}: {
  data: AccountingData;
  pendingBills: Bill[];
  receivable: number;
  due: number;
  setDialog: (dialog: Dialog) => void;
  correctInvoice: CorrectInvoice;
  run: Mutation;
  busy: boolean;
  paymentQueue?: ReactNode;
}) {
  return (
    <>
      <div className={styles.metrics}>
        <Metric
          title="Por cobrar"
          value={receivable}
          detail="Pedidos + otras cuentas abiertas"
        />
        <Metric
          title="Por pagar"
          value={due}
          detail="Facturas y compromisos registrados"
        />
        <Metric
          title="Vencido por pagar"
          value={pendingBills
            .filter(
              (b) => b.direction === "payable" && b.dueDate < ledgerToday(),
            )
            .reduce((s, b) => s + b.amountCents - b.paidCents, 0)}
          detail="Vencimientos anteriores a hoy"
        />
      </div>
      <section className={styles.card}>
        <div className={styles.cardTitle}>
          <h3>Proveedores y otras cuentas</h3>
          <button
            className="btn btn-primary"
            onClick={() => setDialog({ type: "bill" })}
          >
            + Cuenta pendiente
          </button>
        </div>
        <p className={styles.caption}>
          Usa esta lista para facturas de proveedores y cobros que no sean
          pedidos de la tienda. Permite registrar pagos parciales. Para corregir
          una factura, anúlala y ábrela desde el filtro Anuladas.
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
                      <a
                        href={`/app/admin?s=pedidos&q=${encodeURIComponent(r.orderNum)}`}
                      >
                        {r.orderNum}
                      </a>
                    </td>
                    <td>{r.customer}</td>
                    <td>{r.status}{r.dueDate && <div>Vence el {r.dueDate.split("-").reverse().join("/")}</div>}</td>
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
  );
}
