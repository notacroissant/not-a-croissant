"use client";
import { useState } from "react";
import type { Order } from "@/lib/types";
import { awaitsHandoff } from "@/lib/adminWorkQueues";
import { sortAdminOrders } from "@/lib/adminOrderSort";
import OrderSummaryRow from "./OrderSummaryRow";
import styles from "./dailyWork.module.css";

export default function DeliveryQueue({ orders, onOpen }: { orders: Order[]; onOpen: (order: Order) => void }) {
  const [date, setDate] = useState("");
  const [method, setMethod] = useState("all");
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase();
  const rows = sortAdminOrders(orders.filter(o => awaitsHandoff(o)
    && (!date || (o.confirmedDate || o.pickupDate) === date)
    && (method === "all" || o.fulfillment === method)
    && (!query || `${o.orderNum} ${o.customerName} ${o.customerPhone || ""}`.toLocaleLowerCase().includes(query))), "delivery");
  return <section className={styles.queue} aria-label="Entregas pendientes">
    <p className={styles.hint}>Pedidos ya preparados. Abre uno para consultar dirección, contactar al cliente y registrar la salida o entrega.</p>
    <label><span className="sr-only">Buscar entrega</span><input className="field" type="search" aria-label="Buscar entrega" placeholder="Pedido o cliente…" value={search} onChange={e => setSearch(e.target.value)} /></label>
    <div className={styles.tools}>
      <label>Fecha · todas si está vacía<input className="field" type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>Forma de entrega<select className="field" value={method} onChange={e => setMethod(e.target.value)}><option value="all">Domicilio y retiro</option><option value="delivery">A domicilio</option><option value="pickup">Retiro</option></select></label>
      {(date || method !== "all" || search) && <button className="btn" onClick={() => { setDate(""); setMethod("all"); setSearch(""); }}>Quitar filtros</button>}
    </div>
    <p role="status" className={styles.hint}>{rows.length} pedidos cargados por entregar{date ? ` · ${date}` : " · todas las fechas, incluidos atrasados y sin fecha"}.</p>
    {!rows.length && <p className="card" style={{ padding: 18 }}>No hay entregas pendientes en esta vista.</p>}
    {[{ title: "En reparto", match: (o: Order) => o.status === 3 }, { title: "Listos para entregar", match: (o: Order) => o.status === 2 }].map(group => {
      const selected = rows.filter(group.match);
      return selected.length ? <section className={styles.queue} key={group.title} aria-label={group.title}><h2>{group.title} · {selected.length}</h2>{selected.map(order => <OrderSummaryRow key={order.id} order={order} onOpen={onOpen} />)}</section> : null;
    })}
  </section>;
}
