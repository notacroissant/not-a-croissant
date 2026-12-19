"use client";

import { useMemo, useState } from "react";
import { customerMatches, type AdminCustomer } from "@/lib/adminCustomers";
import { bands, repeatSummary, type Segment } from "@/lib/customerRetention";
import { fmtCents } from "@/lib/format";
import { nyDay, showDate } from "@/lib/paymentTerms";
import styles from "./CustomerRetention.module.css";

const channels = [["all", "Todos"], ["retail", "Particulares"], ["wholesale", "Mayoristas"]] as const;
const number = new Intl.NumberFormat("es", { maximumFractionDigits: 1 });
const duration = (n: number | null) => n === null ? "—" : n === 1 ? "1 día" : number.format(n) + " días";
const rate = new Intl.NumberFormat("es", { style: "percent", maximumFractionDigits: 1 });

interface Props {
  customers: AdminCustomer[];
  onOpen: (customer: AdminCustomer, focus: HTMLButtonElement) => void;
  partial: boolean;
}

export default function CustomerRetention({ customers, onOpen, partial }: Props) {
  const [segment, setSegment] = useState<Segment>("all");
  const [group, setGroup] = useState("all");
  const [band, setBand] = useState("");
  const [sort, setSort] = useState("net");
  const [query, setQuery] = useState("");
  const today = nyDay();
  const summary = useMemo(() => partial ? null : repeatSummary(customers, segment, today), [customers, segment, partial, today]);
  if (!summary) return <p className={styles.note} role="status">Recompra pendiente. Necesitamos todas las fichas y el historial completo. Si aún faltan pedidos, carga más historial arriba.</p>;
  const { rows, count, repeat, ticket, interval } = summary;
  const visible = rows.filter(r => (group === "all" || (group === "repeat" ? r.count > 1 : r.count === 1)) &&
    (!band || r.band === band) && customerMatches(r.customer, query)).sort((a, b) => {
    const delta = sort === "count" ? b.count - a.count : sort === "days" ? (b.days ?? -1) - (a.days ?? -1) :
      sort === "ticket" ? b.ticket - a.ticket : b.net - a.net;
    return delta || b.net - a.net || a.customer.name.localeCompare(b.customer.name);
  });
  const reset = () => { setGroup("all"); setBand(""); setQuery(""); setSort("net"); };
  const buyers = rows.length === 1 ? "1 comprador" : rows.length + " compradores";
  const filtered = group !== "all" || band || query || sort !== "net";
  return <section className={styles.panel} aria-label="Recompra de clientes">
    <div className={styles.channel} role="group" aria-label="Tipo de compra">
      {channels.map(([key, label]) => <button key={key} type="button" aria-pressed={segment === key}
        onClick={() => { setSegment(key); reset(); }}>{label}</button>)}
    </div>
    <div className={styles.overview}>
      <div className={styles.hero}>
        <span>Volvieron a comprar</span>
        <strong>{summary.rate === null ? "—" : rate.format(summary.rate)}</strong>
        <span>{repeat} de {buyers}</span>
        <div className={styles.track} aria-hidden="true"><div style={{width: (summary.rate ?? 0) * 100 + "%"}} /></div>
      </div>
      <dl className={styles.stats}>
        <div><dt>Una sola compra</dt><dd>{rows.length - repeat}</dd></div>
        <div><dt>Compras pagadas</dt><dd>{count}</dd></div>
        <div><dt>Ticket promedio</dt><dd>{ticket === null ? "—" : fmtCents(ticket)}</dd></div>
        <div><dt>Entre compras</dt><dd>{duration(interval)}</dd></div>
      </dl>
    </div>
    <details className={styles.explain}>
      <summary>Cómo se calcula · Historial hasta el {showDate(today)}</summary>
      <p>Recompra es el porcentaje de compradores identificados con dos o más compras pagadas. Cada plan prepagado cuenta una vez. Se excluyen pruebas, cancelaciones, pedidos sin pagar, devoluciones totales y cuentas eliminadas.</p>
      <p>El ticket es el cobrado neto con propinas y devoluciones parciales dividido entre las compras. El promedio entre compras usa los intervalos de cada cliente en días de Nueva York. Si falta alguna fecha de cobro, esa ficha se muestra sin fecha y queda fuera de los cálculos de tiempo.</p>
      <p>La tarifa de cada pedido determina el grupo. Una persona puede comprar en ambos grupos y se cuenta una vez en Todos. Los filtros de la lista no cambian el resumen.</p>
    </details>
    <div className={styles.tools}>
      <label>Buscar cliente<input className="field" type="search" value={query} placeholder="Nombre…" onChange={e => setQuery(e.target.value)} /></label>
      <label>Compras<select className="field" value={group} onChange={e => setGroup(e.target.value)}>
        <option value="all">Todas</option><option value="repeat">Dos o más</option><option value="once">Solo una</option>
      </select></label>
      <label>Días sin comprar<select className="field" value={band} onChange={e => setBand(e.target.value)}>
        <option value="">Todos</option>
        {bands.map(b => <option key={b} value={b}>{b} ({rows.filter(r => r.band === b).length})</option>)}
      </select></label>
      <label>Ordenar por<select className="field" value={sort} onChange={e => setSort(e.target.value)}>
        <option value="net">Mayor gasto</option><option value="count">Más compras</option>
        <option value="days">Más días sin compra</option><option value="ticket">Mayor ticket</option>
      </select></label>
    </div>
    <div className={styles.counter}>
      <span role="status">{visible.length} de {buyers}</span>
      {filtered && <button className="btn" type="button" onClick={reset}>Limpiar filtros</button>}
    </div>
    {visible.length === 0 ? <p className={styles.note}>{rows.length ? "Nadie coincide con los filtros." : "Todavía no hay compras pagadas para este grupo."}</p> :
      <ol className={styles.list}>{visible.map((r, index) =>
        <li key={r.customer.key}><button type="button" onClick={e => onOpen(r.customer, e.currentTarget)}>
          <span className={styles.identity}><b>{index + 1}. {r.customer.name || "Sin nombre"}</b>
            <small>{r.count === 1 ? "1 compra" : r.count + " compras"}{r.customer.badges.includes("vip") && " · VIP"}</small></span>
          <span className={styles.total}><small>Cobrado neto</small><b>{fmtCents(r.net)}</b></span>
          <span><small>Último cobro</small>{r.last ? showDate(r.last) : "Sin fecha"}
            {r.days !== null && <small>{r.days === 0 ? "Hoy" : "Hace " + duration(r.days)}</small>}</span>
          <span><small>Ticket promedio</small>{fmtCents(r.ticket)}</span>
          <span><small>Entre compras</small>{duration(r.interval)}</span>
          <span className={styles.link}>Ver ficha →</span>
        </button></li>)}</ol>}
  </section>;
}
