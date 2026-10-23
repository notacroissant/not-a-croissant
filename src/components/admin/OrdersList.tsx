"use client";
import { useEffect, useState } from "react";
import type { Order } from "@/lib/types";
import { isTestOrder } from "@/lib/kitchen";
import { sortAdminOrders, type AdminOrderSort } from "@/lib/adminOrderSort";
import { adminOrderAttention, adminPaymentSummary } from "@/lib/adminOrderAttention";
import OrderSummaryRow from "./OrderSummaryRow";
import ShareOrderLink from "./ShareOrderLink";
import styles from "./ordersList.module.css";

export type OrderListFilter = "new" | "all" | "done" | "active" | "coordinar" | "pending" | "sinfactura" | "cancelled" | "address" | "proof";
function matches(order: Order, filter: OrderListFilter, unread: Set<string>) {
  const real = !isTestOrder(order, order.adminNote || "");
  const open = real && !order.cancelledAt && order.paymentStatus !== "refunded";
  switch (filter) {
    case "active": return open && order.status < 4;
    case "new": return open && order.status < 4 && unread.has(order.id);
    case "pending": return open && adminPaymentSummary(order).dueCents > 0;
    case "address": return open && order.status < 4 && adminOrderAttention(order).kind === "address";
    case "proof": return open && order.paymentStatus === "pending" && order.paymentMethod === "zelle" && !!order.zelleProofUrl;
    case "coordinar": return open && order.status < 4 && !order.confirmedDate;
    case "done": return open && order.status === 4;
    case "sinfactura": return open && !!order.wholesale && !order.stripeInvoiceId && order.paymentStatus !== "paid";
    case "cancelled": return !!order.cancelledAt;
    default: return true;
  }
}
const labels: Record<OrderListFilter, string> = { active: "Por atender", new: "Nuevos", pending: "Por cobrar", all: "Todos", coordinar: "Fecha por confirmar", done: "Entregados", sinfactura: "Sin factura", cancelled: "Cancelados", address: "Revisar dirección", proof: "Revisar comprobantes" };
const primary: OrderListFilter[] = ["active", "new", "pending", "all"];
const tasks: OrderListFilter[] = ["address", "coordinar", "proof"];

export default function OrdersList({ orders, unread, onOpen, seed }: {
  orders: Order[]; unread: string[]; onOpen: (order: Order) => void;
  seed?: { q: string; n: number; filter?: OrderListFilter } | null;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<OrderListFilter>("active");
  const [sort, setSort] = useState<AdminOrderSort>("newest");
  const [fulfillment, setFulfillment] = useState("all");
  useEffect(() => { if (seed) { setSearch(seed.q); setFilter(seed.filter ?? "all"); setSort("newest"); setFulfillment("all"); } }, [seed]);
  const unreadSet = new Set(unread);
  const q = search.trim().toLocaleLowerCase();
  const shown = sortAdminOrders(orders.filter(o => matches(o, filter, unreadSet) && (fulfillment === "all" || o.fulfillment === fulfillment) && (!q || [o.orderNum, o.customerName, o.customerEmail, o.customerPhone].some(value => value?.toLocaleLowerCase().includes(q)))), sort);
  const extra = !primary.includes(filter) || fulfillment !== "all" || sort !== "newest";
  function reset() { setSearch(""); setFilter("active"); setSort("newest"); setFulfillment("all"); }
  return <section className={styles.workspace} aria-label="Lista de pedidos">
    <nav className={styles.filters} aria-label="Vistas de pedidos">{primary.map(key => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{labels[key]} <span>{orders.filter(o => matches(o, key, unreadSet)).length}</span></button>)}</nav>
    <nav className={styles.tasks} aria-label="Pendientes por revisar">{tasks.map(key => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{labels[key]} <strong>{orders.filter(o => matches(o, key, unreadSet)).length}</strong></button>)}</nav>
    <div className={styles.toolbar}><label className={styles.search}><span className="sr-only">Buscar pedidos</span><input className="field" placeholder="Buscar pedido o cliente…" value={search} onChange={e => setSearch(e.target.value)} /></label><details className={styles.more}><summary>Opciones{extra ? " ·" : ""}</summary><div className={styles.options}>
      <label>Entrega<select className="field" value={fulfillment} onChange={e => setFulfillment(e.target.value)}><option value="all">Pickup y delivery</option><option value="pickup">Solo pickup</option><option value="delivery">Solo delivery</option></select></label>
      <label>Vista<select className="field" value={filter} onChange={e => setFilter(e.target.value as OrderListFilter)}>{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Orden<select className="field" value={sort} onChange={e => setSort(e.target.value as AdminOrderSort)}><option value="newest">Más recientes primero</option><option value="oldest">Primero en entrar</option><option value="delivery">Fecha de entrega</option></select></label>
    <div className={styles.share}><ShareOrderLink /></div></div></details></div>
    <div className={styles.results}><span role="status">{shown.length} {shown.length === 1 ? "pedido" : "pedidos"}{!primary.includes(filter) ? ` · ${labels[filter]}` : ""}{fulfillment !== "all" ? ` · ${fulfillment}` : ""} · {sort === "newest" ? "Recientes primero" : sort === "oldest" ? "Primero en entrar" : "Por fecha de entrega"}</span>{(search || extra || filter !== "active") && <button type="button" onClick={reset}>Restablecer vista</button>}</div>
    {shown.length ? <div className={styles.list}><div className={styles.columns} aria-hidden="true"><span>Pedido / cliente</span><span>Productos</span><span>Entrega</span><span>Pago / total</span><span>Siguiente paso</span></div>{shown.map(order => <OrderSummaryRow key={order.id} order={order} onOpen={onOpen} isNew={unreadSet.has(order.id)} layout="list" />)}</div> : <div className={styles.empty}><strong>{orders.length ? "No hay pedidos en esta vista" : "Todavía no hay pedidos"}</strong><p>{orders.length ? "Prueba otra búsqueda o restablece los filtros." : "Los nuevos aparecerán aquí, primero en la lista."}</p>{!!orders.length && <button type="button" className="btn" onClick={reset}>Restablecer vista</button>}</div>}
    <p className={styles.hint}>Horas de entrada de Nueva York. «Nuevo» indica que aún no abriste el pedido en este dispositivo. Los conteos corresponden a los pedidos cargados.</p>
  </section>;
}

