"use client";

import { useState } from "react";
import { validLedgerDate, type AccountingData, type TrackedBalance } from "@/lib/accounting";
import { referenceCents, trackedBalance } from "@/lib/balanceTracking";
import { fmtCents } from "@/lib/format";
import { newYorkDateTime } from "@/lib/paymentDate";
import { dateLabel } from "./workspaceFormat";
import type { Mutation } from "./workspaceTypes";
import styles from "./BalanceTracking.module.css";

type Props = { data: AccountingData; today: string; busy: boolean; run: Mutation; demo: boolean };
const name = { bank: "Banco", cash: "Caja" };

function ReferenceForm({ data, today, busy, run, kind, close }: Props & { kind: TrackedBalance; close: () => void }) {
  const ref = data.config.balanceReferences?.[kind];
  const [date, setDate] = useState(ref?.date ?? today);
  const [value, setValue] = useState(ref ? (ref.cents / 100).toFixed(2) : "");
  const [point, setPoint] = useState(ref?.point ?? (kind === "bank" ? "start" : "end"));
  const cents = referenceCents(value, kind);
  const valid = cents !== null && validLedgerDate(date) && date >= data.config.startDate && date <= today;
  const same = ref && cents === ref.cents && date === ref.date && point === ref.point;
  return <form className={styles.form} onSubmit={async e => {
    e.preventDefault();
    if (!valid || same || busy) return;
    const ok = await run({
      action: "balance-reference", key: kind, cents, point, date, previousVersion: ref?.version ?? 0,
      accountId: kind === "bank" ? data.config.bankAccount : data.config.cashAccount,
    });
    if (ok) close();
  }}>
    <label>{kind === "bank" ? "Saldo del banco en USD" : "Efectivo contado en USD"}
      <input className="field" inputMode="decimal" value={value} placeholder="0.00" autoComplete="off"
        disabled={busy} required onChange={e => setValue(e.target.value)} />
    </label>
    {value && cents === null && <span role="alert">Revisa el importe. Usa hasta dos decimales.</span>}
    <label>Fecha de referencia
      <input className="field" type="date" min={data.config.startDate} max={today} value={date}
        disabled={busy} required onChange={e => setDate(e.target.value)} />
    </label>
    <label>Momento del saldo
      <select className="field" value={point} disabled={busy} onChange={e => setPoint(e.target.value === "start" ? "start" : "end")}>
        <option value="start">Al empezar el día</option>
        <option value="end">Al cerrar el día</option>
      </select>
    </label>
    <p>{point === "start" ? "Usa el saldo anterior al primer movimiento del día. Incluiremos los movimientos de esa fecha." :
      "Usa el saldo después del último movimiento del día. El seguimiento empezará al día siguiente."}</p>
    {valid && <p><b>{name[kind]} · {fmtCents(cents)}</b> al {point === "start" ? "inicio" : "cierre"} del {dateLabel(date)}. {ref ? "Sustituye la referencia anterior." : ""} El libro no cambia.</p>}
    <div className={styles.actions}>
      <button type="button" className="btn" disabled={busy} onClick={close}>Cancelar</button>
      <button className="btn btn-primary" disabled={!valid || !!same || busy}>{busy ? "Guardando…" : "Guardar referencia"}</button>
    </div>
  </form>;
}

function BalanceCard({ kind, ...props }: Props & { kind: TrackedBalance }) {
  const { data, today, busy, demo } = props;
  const [edit, setEdit] = useState(false);
  const [limit, setLimit] = useState(10);
  const balance = trackedBalance(data, kind, today);
  const ref = balance?.ref;
  const totals = balance?.totals;
  return <section className={styles.card} aria-label={name[kind]}>
    <h4>{name[kind]} · {kind === "bank" ? "Débito y depósitos" : "Efectivo"}</h4>
    {ref ? <>
      <strong className={styles.amount}>{totals ? fmtCents(totals.estimate) : "Por verificar"}</strong>
      <p>Referencia de {fmtCents(ref.cents)} al {ref.point === "start" ? "inicio" : "cierre"} del {dateLabel(ref.date)}</p>
      {totals ? <details>
        <summary>{totals.rows.length === 1 ? "1 movimiento" : totals.rows.length + " movimientos"} · Ver detalle</summary>
        <div className={styles.row}><span>Entradas</span><b>+{fmtCents(totals.incoming)}</b></div>
        <div className={styles.row}><span>Salidas</span><b>−{fmtCents(totals.outgoing)}</b></div>
        {totals.rows.slice(0, limit).map(row => <div key={row.id} className={styles.row}>
          <span>{dateLabel(row.date)} · {row.description}</span><b>{row.value > 0 ? "+" : "−"}{fmtCents(Math.abs(row.value))}</b>
        </div>)}
        {totals.rows.length > limit && <button className="btn" onClick={() => setLimit(limit + 10)}>Ver más movimientos</button>}
      </details> : <p>Faltan movimientos por cargar.</p>}
    </> : <>
      <strong className={styles.missing}>{kind === "cash" ? "Pendiente de contar" : "Sin referencia"}</strong>
      <p>{kind === "cash" ? "Puedes contar el efectivo al cerrar el día y añadirlo después." : "Indica el saldo con el que quieres empezar."}</p>
    </>}
    {!demo && (edit ? <ReferenceForm {...props} kind={kind} close={() => setEdit(false)} /> :
      <button className={styles.edit} type="button" disabled={busy} onClick={() => setEdit(true)}>
        {ref ? "Cambiar referencia de " + name[kind].toLowerCase() : kind === "cash" ? "Añadir efectivo contado" : "Añadir saldo del banco"}
      </button>)}
  </section>;
}

export default function BalanceTracking({ refresh, ...props }: Props & { refresh: () => void }) {
  const { data, today, busy, demo } = props;
  const synced = data.config.lastSyncAt ? newYorkDateTime(data.config.lastSyncAt) : null;
  const pending = data.receivables.reduce((total, r) => total + r.amountCents, 0);
  const ordersLoaded = data.receivablesComplete ?? (data.complete && data.purchaseSourcesComplete !== false);
  return <section className={styles.panel} aria-label="Seguimiento de banco y caja">
    <div className={styles.head}>
      <div><h3>Banco y caja</h3><p>Estimación al {dateLabel(today)} según los movimientos registrados en cada cuenta.</p></div>
      {!demo && <button className="btn" type="button" disabled={busy} onClick={refresh}>Actualizar vista</button>}
    </div>
    <div className={styles.cards}>
      {(["bank", "cash"] as const).map(kind => <BalanceCard key={kind + (data.config.balanceReferences?.[kind]?.version ?? 0)} {...props} kind={kind} />)}
      <section className={styles.card} aria-label="Pedidos por cobrar">
        <h4>Pedidos por cobrar</h4>
        <strong className={styles.amount}>{ordersLoaded ? fmtCents(pending) : "Vista parcial"}</strong>
        <p>Los pedidos pendientes no se suman al banco ni a la caja.</p>
        {!demo && <a className={styles.edit} href="/app/admin?s=pagos">Revisar cobros →</a>}
      </section>
    </div>
    {(!data.complete || !synced || synced.slice(0, 10) < today || data.config.lastSyncError) &&
      <p className={styles.warning}>El libro tiene datos pendientes de actualizar. La estimación puede cambiar.</p>}
    <p>Sin conexión directa al banco. {synced ? "Última sincronización del libro en Nueva York · " + dateLabel(synced.slice(0, 10)) + " a las " + synced.slice(11, 16) + "." : "Libro sin sincronizar."} Los filtros de gastos no cambian estos saldos.</p>
  </section>;
}
