"use client";
import { useEffect, useId, useState } from "react";
import type { Order } from "@/lib/types";
import { isTestOrder, kitchenDate } from "@/lib/kitchen";
import { sortAdminOrders, type AdminOrderSort } from "@/lib/adminOrderSort";
import { adminOrderAttention, adminPaymentSummary } from "@/lib/adminOrderAttention";
import { needsCoordination, awaitingCustomerProof } from "@/lib/adminWorkQueues";
import { adminOrderDateError, adminOrderDateSummary, DEFAULT_ORDER_DATE_FILTER, matchesAdminOrderDate, type AdminOrderDateField, type AdminOrderDatePeriod } from "@/lib/adminOrderDateFilter";
import OrderSummaryRow from "./OrderSummaryRow";
import DriverAssignments from "./DriverAssignments";
import ShareOrderLink from "./ShareOrderLink";
import styles from "./ordersList.module.css";

export type OrderListFilter = "new" | "all" | "done" | "active" | "coordinar" | "pending" | "sinfactura" | "cancelled" | "address" | "proof" | "coordinate" | "waiting";
function matches(order: Order, filter: OrderListFilter, unread: Set<string>) {
  const real = !isTestOrder(order, order.adminNote || "");
  const open = real && !order.cancelledAt && order.paymentStatus !== "refunded";
  switch (filter) {
    case "coordinate": return needsCoordination(order);
    case "waiting": return awaitingCustomerProof(order);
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
const labels: Record<OrderListFilter, string> = { active: "Activos", coordinate: "Por coordinar", new: "Nuevos", pending: "Por cobrar", all: "Todos", coordinar: "Fecha por confirmar", done: "Entregados", sinfactura: "Sin factura", cancelled: "Cancelados", address: "Revisar dirección", proof: "Revisar comprobantes", waiting: "Zelle sin comprobante" };
const primary: OrderListFilter[] = ["active", "coordinate", "all"];

export default function OrdersList({ orders, unread, onOpen, seed, historyIncomplete = false }: {
  orders: Order[]; unread: string[]; onOpen: (order: Order) => void;
  seed?: { q: string; n: number; filter?: OrderListFilter } | null;
  historyIncomplete?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<OrderListFilter>("active");
  const [sort, setSort] = useState<AdminOrderSort>("newest");
  const [fulfillment, setFulfillment] = useState("all");
  const [dateFilter, setDateFilter] = useState(DEFAULT_ORDER_DATE_FILTER);
  const [today, setToday] = useState(() => kitchenDate());
  const dateHintId = useId(), dateErrorId = useId();
  useEffect(() => {
    const refresh = () => setToday(kitchenDate());
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, []);
  useEffect(() => { if (seed) { setSearch(seed.q); setFilter(seed.filter ?? "all"); setSort("newest"); setFulfillment("all"); setDateFilter(DEFAULT_ORDER_DATE_FILTER); } }, [seed]);
  const unreadSet = new Set(unread);
  const q = search.trim().toLocaleLowerCase();
  const scoped = orders.filter(o => matchesAdminOrderDate(o, dateFilter, today) && (fulfillment === "all" || o.fulfillment === fulfillment) && (!q || [o.orderNum, o.customerName, o.customerEmail, o.customerPhone].some(value => value?.toLocaleLowerCase().includes(q))));
  const shown = sortAdminOrders(scoped.filter(o => matches(o, filter, unreadSet)), sort);
  const extra = !primary.includes(filter) || fulfillment !== "all";
  const dateError = adminOrderDateError(dateFilter);
  function reset() { setSearch(""); setFilter("active"); setSort("newest"); setFulfillment("all"); setDateFilter(DEFAULT_ORDER_DATE_FILTER); }
  function changePeriod(period: AdminOrderDatePeriod) {
    setDateFilter(current => ({ ...current, period, from: current.from || today, to: current.to || current.from || today }));
  }
  return <section className={styles.workspace} aria-label="Lista de pedidos">
    <div className={styles.toolbar}><label className={styles.search}><span className="sr-only">Buscar pedidos</span><input className="field" placeholder="Buscar pedido o cliente…" value={search} onChange={e => setSearch(e.target.value)} /></label><details className={styles.more}><summary>Más filtros{extra ? " ·" : ""}</summary><div className={styles.options}>
      <label>Tipo de entrega<select className="field" value={fulfillment} onChange={e => setFulfillment(e.target.value)}><option value="all">Domicilio y retiro</option><option value="pickup">Solo retiro</option><option value="delivery">Solo domicilio</option></select></label>
      <label>Vista<select className="field" value={filter} onChange={e => setFilter(e.target.value as OrderListFilter)}>{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    </div></details></div>
    <nav className={styles.filters} aria-label="Vistas de pedidos">{primary.map(key => <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{labels[key]} <span>{scoped.filter(o => matches(o, key, unreadSet)).length}</span></button>)}</nav>
    <div className={styles.dateFilters} role="group" aria-label="Filtrar pedidos por fecha" aria-describedby={dateHintId}>
      <label>Filtrar por fecha de<select className="field" value={dateFilter.field} onChange={e => {
        const field = e.target.value as AdminOrderDateField;
        setDateFilter(current => ({ ...current, field, period: current.period === "undated" ? "all" : current.period }));
      }}><option value="delivery">Entrega / retiro</option><option value="created">Pedido recibido</option></select></label>
      <label>Período<select className="field" value={dateFilter.period} onChange={e => changePeriod(e.target.value as AdminOrderDatePeriod)}>
        <option value="all">Todas</option><option value="today">Hoy</option><option value="tomorrow">Mañana</option><option value="week">Próximos 7 días</option><option value="day">Elegir día</option><option value="range">Entre fechas</option>{dateFilter.field === "delivery" && <option value="undated">Sin fecha</option>}
      </select></label>
      {(dateFilter.period === "day" || dateFilter.period === "range") && <div className={styles.dateInputs}>
        <label>{dateFilter.period === "day" ? "Día" : "Desde"}<input className="field" type="date" value={dateFilter.from} aria-invalid={!!dateError} aria-describedby={dateError ? dateErrorId : undefined} onChange={e => setDateFilter(current => ({ ...current, from: e.target.value }))} /></label>
        {dateFilter.period === "range" && <label>Hasta<input className="field" type="date" value={dateFilter.to} min={dateFilter.from || undefined} aria-invalid={!!dateError} aria-describedby={dateError ? dateErrorId : undefined} onChange={e => setDateFilter(current => ({ ...current, to: e.target.value }))} /></label>}
      </div>}
      <p id={dateHintId} className={styles.dateHint}>{dateFilter.field === "delivery" ? "Fecha confirmada de entrega o retiro; si falta, se usa la solicitada." : "Día en que entró el pedido, en horario de Nueva York."}</p>
      {dateError && <p id={dateErrorId} className={styles.dateError} role="alert">{dateError}</p>}
    </div>
    {historyIncomplete && dateFilter.period !== "all" && <p className={styles.historyHint}>Hay historial sin cargar. Para revisar fechas anteriores, usa «Cargar 100 pedidos anteriores» al final de la lista.</p>}
    <div className={styles.sortRow}><label>Ordenar por<select className="field" value={sort} onChange={e => setSort(e.target.value as AdminOrderSort)}><option value="newest">Entrada: más recientes</option><option value="oldest">Entrada: más antiguos</option><option value="delivery">Entrega: más próxima</option></select></label></div>
    <div className={styles.results}><span role="status">{dateError ? "Completa las fechas para ver los pedidos" : `${shown.length} ${shown.length === 1 ? "pedido" : "pedidos"} · ${labels[filter]} · ${adminOrderDateSummary(dateFilter, today)}`}{fulfillment !== "all" ? ` · ${fulfillment === "delivery" ? "A domicilio" : "Retiro"}` : ""}</span>{(search || extra || filter !== "active" || sort !== "newest" || dateFilter.period !== "all" || dateFilter.field !== "delivery") && <button type="button" onClick={reset}>Restablecer vista</button>}</div>
    {shown.length ? <div className={styles.list}><div className={styles.columns} aria-hidden="true"><span>Pedido / cliente</span><span>Productos</span><span>Entrega</span><span>Pago / total</span><span>Siguiente paso</span></div>{shown.map(order => <OrderSummaryRow key={order.id} order={order} onOpen={onOpen} isNew={unreadSet.has(order.id)} layout="list" showReceived={dateFilter.field === "created"} />)}</div> : !dateError && <div className={styles.empty}><strong>{orders.length ? "No hay pedidos en esta vista" : "Todavía no hay pedidos"}</strong><p>{orders.length ? "Prueba otra fecha, cambia la vista o restablece los filtros." : "Los nuevos aparecerán aquí."}</p>{!!orders.length && <button type="button" className="btn" onClick={reset}>Restablecer vista</button>}</div>}
    <DriverAssignments orders={orders} />
    <details className={styles.listTools}><summary>Compartir enlace para nuevos pedidos</summary><ShareOrderLink /></details>
    <p className={styles.hint}>Horas de entrada de Nueva York. «Nuevo» indica que aún no abriste el pedido en este dispositivo. Los conteos corresponden a los pedidos cargados.</p>
  </section>;
}

