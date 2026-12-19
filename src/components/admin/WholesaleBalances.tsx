"use client";
import { useState } from "react";
import { adminCustomers } from "@/lib/adminCustomers";
import { fmtCents } from "@/lib/format";
import { dueLabels, dueDate, dueText, dueBucket, invoiceCredit, nyDay, orderDue, showDate, validDueDate, type DueBucket } from "@/lib/paymentTerms";
import type { Order } from "@/lib/types";
import styles from "./paymentTerms.module.css";

const buckets = Object.keys(dueLabels) as DueBucket[];
const sum = (orders: Order[]) => orders.reduce((s, order) => s + orderDue(order), 0);
export default function WholesaleBalances({ orders, onOpen, partial, loadMore, loading, search }: {
  orders: Order[]; onOpen: (o: Order) => void; partial?: boolean; loadMore?: () => void; loading?: boolean; search: string;
}) {
  const [filter, setFilter] = useState<DueBucket | null>(null);
  const today = nyDay();
  const eligible = orders.filter(o => o.wholesale && orderDue(o) && [o.customerName, o.customerEmail, o.orderNum]
    .some(field => field?.toLocaleLowerCase().includes(search)));
  const customers = adminCustomers(eligible, {});
  const all = customers.flatMap(c => c.orders);
  const visible = customers.map(c => ({ ...c, orders: c.orders
    .filter(o => !filter || dueBucket(o, today) === filter)
    .sort((a,b) => (dueDate(a) ?? "9999").localeCompare(dueDate(b) ?? "9999")) }))
    .filter(c => c.orders.length).sort((a,b) => sum(b.orders) - sum(a.orders));
  if (!all.length && !partial && !filter) return null;
  return <section className={styles.card} aria-label="Saldos mayoristas">
    <div className={styles.heading}>
      <div><h3>Por cobrar · Mayoristas</h3><p>{all.length} {all.length === 1 ? "pedido" : "pedidos"}{partial ? " · Vista parcial" : ""}{search && " · Búsqueda actual"}</p></div>
      <strong>{fmtCents(sum(all))}</strong>
    </div>
    {loadMore && <button className="btn" disabled={loading} onClick={loadMore}>{loading ? "Cargando…" : "Cargar 100 pedidos anteriores"}</button>}
    <div className={styles.tiles}>
      {buckets.map(key => {
        const due = all.filter(o => dueBucket(o, today) === key);
        return <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(filter === key ? null : key)}>
          <span>{dueLabels[key]} · {due.length}</span><b>{fmtCents(sum(due))}</b>
        </button>;
      })}
    </div>
    <p>Solo pedidos con tarifa mayorista. Los importes ya incluyen las diferencias pendientes. Toca una categoría para filtrar.</p>
    {filter && <button className="btn" onClick={() => setFilter(null)}>Ver todos los vencimientos</button>}
    {!visible.length && <p>Sin saldos en esta vista.</p>}
    {visible.map(c => <details className={styles.customer} key={c.key}>
      <summary>{c.name} · {c.orders.length} {c.orders.length === 1 ? "pedido" : "pedidos"} · {fmtCents(sum(c.orders))}</summary>
      <p>Entregado · {fmtCents(sum(c.orders.filter(o=>o.status === 4)))} · Sin entregar · {fmtCents(sum(c.orders.filter(o=>o.status !== 4)))}</p>
      {c.orders.map(o => <button key={o.id} className={styles.line} onClick={() => onOpen(o)}>
        <span>{o.orderNum} · {o.status === 4 ? "Entregado" : o.fulfillment === "pickup" ? "Retiro" : "Entrega"} {validDueDate(o.confirmedDate) && showDate(o.confirmedDate)}</span>
        <b>{fmtCents(orderDue(o))} ›</b>
        <span data-late={dueBucket(o, today) === "late"}>{dueText(o, today)}</span>
        {invoiceCredit(o)>0 && <small>Abono · {fmtCents(invoiceCredit(o))}</small>}
      </button>)}
    </details>)}
  </section>;
}
