"use client";
import ReceiptLink from "./ReceiptLink";

import { useState } from "react";
import { fmtCents } from "@/lib/format";
import { ledgerToday, type AccountingData, type Bill } from "@/lib/accounting";
import styles from "./accounting.module.css";
import { InvoiceItems } from "./InvoiceCapture";
import { canCorrectInvoice } from "@/lib/invoiceCorrections";
import type { Mutation, CorrectInvoice } from "./workspaceTypes";
import { dateLabel, normalized } from "./workspaceFormat";

export function Bills({
  data,
  onSettle,
  onCorrect,
  run,
  busy,
}: {
  data: AccountingData;
  onCorrect: CorrectInvoice;
  onSettle: (bill: Bill) => void;
  run: Mutation;
  busy: boolean;
}) {
  const [filter, setFilter] = useState("open"),
    [q, setQ] = useState("");
  const bills = data.bills
    .filter(
      (b) =>
        (filter === "all" ||
          (filter === "cancelled"
            ? !!b.cancelledAt
            : !b.cancelledAt && b.paidCents < b.amountCents)) &&
        normalized(`${b.contact} ${b.reference} ${b.description}`).includes(normalized(q)),
    )
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return (
    <>
      <div className={styles.filters}>
        <label>
          Buscar cuenta
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Proveedor, cliente o referencia"
          />
        </label>
        <label>
          Estado
          <select value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="open">Pendientes</option>
            <option value="cancelled">Anuladas</option>
            <option value="all">Todas, incluidas pagadas y anuladas</option>
          </select>
        </label>
      </div>
      <div className={styles.tableWrap}>
        <table>
          <thead>
            <tr>
              <th>Contacto y concepto</th>
              <th>Vencimiento</th>
              <th>Importe</th>
              <th>Saldo</th>
              <th>Acción</th>
            </tr>
          </thead>
          <tbody>
            {bills.map((b) => (
              <tr key={b.id}>
                <td>
                  <strong>{b.contact}</strong>
                  <small>
                    {b.description} · {b.reference}
                  </small>
                  <span className={styles.badge}>
                    {b.direction === "payable" ? "Por pagar" : "Por cobrar"}
                  </span>
                </td>
                <td>
                  {dateLabel(b.dueDate)}
                  {!b.cancelledAt && b.amountCents > b.paidCents && b.dueDate < ledgerToday() && (
                    <small className={styles.overdue}>Vencido</small>
                  )}
                </td>
                <td className={styles.number}>{fmtCents(b.amountCents)}</td>
                <td className={styles.number}>
                  {fmtCents(b.cancelledAt ? 0 : b.amountCents - b.paidCents)}
                  <small>
                    {b.cancelledAt
                      ? "Anulada"
                      : b.paidCents === b.amountCents
                        ? "Saldada"
                        : b.paidCents
                          ? "Pago parcial"
                          : "Pendiente"}
                  </small>
                </td>
                <td>
                  {!b.cancelledAt && b.paidCents < b.amountCents && (
                    <button className="btn" disabled={busy} onClick={() => onSettle(b)}>
                      Registrar {b.direction === "payable" ? "pago" : "cobro"}
                    </button>
                  )}
                  {!b.paidCents && !b.cancelledAt && (
                    <button
                      className={styles.link}
                      disabled={busy}
                      onClick={async () => {
                        const reason = prompt("Motivo para anular esta cuenta pendiente:");
                        if (reason) await run({ action: "cancel-bill", id: b.id, reason });
                      }}
                    >
                      Anular
                    </button>
                  )}
                  {canCorrectInvoice("bill", b) && (
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => void onCorrect({ sourceType: "bill", sourceId: b.id })}
                    >
                      Registrar factura corregida
                    </button>
                  )}
                  {b.replacedBy && (
                    <small>Factura corregida registrada. El original anulado se conserva.</small>
                  )}
                  {b.replacementOf && <small>Corrección de una factura anulada.</small>}
                  {b.invoice && <InvoiceItems invoice={b.invoice} />}
                  {b.receiptUrl && (
                    <ReceiptLink url={b.receiptUrl}>
                      Comprobante ↗
                    </ReceiptLink>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!bills.length && <p>No hay cuentas con estos filtros.</p>}
    </>
  );
}
