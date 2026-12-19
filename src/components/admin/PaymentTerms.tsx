"use client";
import { useState } from "react";
import type { Order } from "@/lib/types";
import { agreement, dueText, hasInvoice, invoiceCredit, nyDay, orderDue, showDate, validDueDate, validTerms, type PaymentTerms } from "@/lib/paymentTerms";
import { fmtCents } from "@/lib/format";
import styles from "./paymentTerms.module.css";

type Term = PaymentTerms | null;
const source = (from: PaymentTerms["from"]) => from === "delivery" ? "la entrega o retiro acordado" : "el pedido";
export function TermsEditor({ value, busy, save }: { value: Term; busy: boolean; save: (next: Term) => void }) {
  const [from, setFrom] = useState(value?.from ?? "");
  const [days, setDays] = useState(String(value?.days ?? ""));
  const next = from ? { from, days: Number(days) } : null;
  const valid = !from || (/^\d{1,3}$/.test(days) && validTerms(next));
  return <details className={styles.card}>
    <summary>Plazo de pago · {value ? value.days + " días desde " + source(value.from) : "Por pedido"}</summary>
    <fieldset disabled={busy}>
      <label>Contar desde
        <select className="field" value={from} onChange={e => setFrom(e.target.value)}>
          <option value="">Elegir en cada pedido</option><option value="delivery">Entrega o retiro acordado</option>
          <option value="order">Creación del pedido</option>
        </select>
      </label>
      {from && <label>Días corridos<input className="field" inputMode="numeric" placeholder="0 a 365" value={days} onChange={e => setDays(e.target.value)} /></label>}
      {!valid && <p>Indica entre 0 y 365 días enteros.</p>}
      <p>Se propone al elegir este cliente en pedidos mayoristas nuevos. Los pedidos anteriores y la autorización de preparación quedan igual.</p>
      <button className="btn btn-primary" disabled={!valid || (from === (value?.from ?? "") && (!from || Number(days) === value?.days))}
        onClick={() => { if (!next || validTerms(next)) save(next); }}>Guardar plazo</button>
    </fieldset>
  </details>;
}

export type Choice = { mode: "auto" | "fixed" | "none"; date: string };
export const initialChoice: Choice = { mode: "auto", date: "" };
export function resolveChoice(choice: Choice, terms?: Term) {
  return choice.mode === "fixed" ? choice.date : choice.mode === "auto" ? terms ?? null : null;
}
export function DueChoice({ choice, change, terms, delivery, loading, error }: {
  choice: Choice; change: (choice: Choice) => void; terms?: Term; delivery: string; loading: boolean; error: boolean;
}) {
  const input = resolveChoice(choice, terms);
  const computed = agreement(input, delivery, nyDay());
  return <section className={styles.card} aria-label="Plazo del pedido">
    <h3>Pago mayorista</h3>
    {loading ? <p role="status">Consultando el plazo del cliente…</p> : <>
      {error && <p role="alert">No se pudo leer la ficha. Comprueba el vencimiento antes de continuar.</p>}
      <label>Vencimiento del pago
        <select className="field" value={choice.mode === "auto" && !terms ? "none" : choice.mode}
          onChange={e => change({ mode: e.target.value as Choice["mode"], date: "" })}>
          {terms && <option value="auto">{terms.from === "delivery" ? "Entrega" : "Pedido"} + {terms.days} días</option>}
          <option value="fixed">Fecha específica</option><option value="none">Sin fecha acordada</option>
        </select>
      </label>
      {choice.mode === "fixed" && <label>Fecha de pago acordada<input className="field" type="date" value={choice.date} onChange={e => change({ ...choice, date: e.target.value })} /></label>}
      {computed && <strong>Vence el {showDate(computed.paymentDueDate)}</strong>}
      {input !== null && !computed && <p>Completa la fecha para calcular el vencimiento.</p>}
      <p>El cobro queda pendiente. La preparación se autoriza aparte en el obrador. Crear el pedido no envía la factura.</p>
    </>}
  </section>;
}

export function OrderDeadline({ order, save }: { order: Order; save?: (o: Order, date: string | null) => Promise<string | null> }) {
  const [date, setDate] = useState(order.paymentDueDate ?? "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  if (!order.wholesale || !orderDue(order)) return null;
  const issued = hasInvoice(order);
  const credit = invoiceCredit(order);
  async function submit() {
    if (!save || busy) return;
    setBusy(true);
    try { setMessage(await save(order, date || null) || "Vencimiento actualizado."); }
    catch { setMessage("No se pudo guardar. Vuelve a abrir el pedido para comprobar la fecha."); }
    finally { setBusy(false); }
  }
  return <section className={styles.card} aria-label="Vencimiento mayorista">
    <b>{dueText(order)}</b>
    {credit > 0 && <p>Abonado en factura · {fmtCents(credit)} · Saldo {fmtCents(orderDue(order))}</p>}
    {order.paymentStatus === "paid" ? <p>Diferencia pendiente tras el pago.</p> : issued ? <p>{order.stripeInvoiceDueDate ? "Fecha de la factura de Stripe." : "Verifica el vencimiento en la factura emitida."}</p>
      : save && <details>
        <summary>{date ? "Cambiar vencimiento" : "Fijar vencimiento"}</summary>
        <label>Fecha fija para este pedido<input className="field" type="date" value={date} onChange={e => { setDate(e.target.value); setMessage(""); }} /></label>
        <p>Una fecha fija se mantiene aunque cambie la entrega. Si borras la fecha, el pedido queda sin plazo.</p>
        <button className="btn" disabled={busy || (!!date && !validDueDate(date)) || date === (order.paymentDueDate ?? "")} onClick={submit}>
          {date ? "Guardar vencimiento" : "Quitar vencimiento"}
        </button>
        {message && <p role="status">{message}</p>}
      </details>}
    {!issued && order.paymentTerms?.from === "delivery" && <p>Se ajusta al cambiar la entrega antes de facturar.</p>}
    <p>El plazo no autoriza la preparación ni registra pagos.</p>
  </section>;
}
