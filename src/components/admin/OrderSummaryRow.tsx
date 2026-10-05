"use client";
import type { Order } from "@/lib/types";
import { STATUS_LABELS } from "@/lib/catalog";
import { describeItems, fmtCents } from "@/lib/format";

import { effectiveTimeSlot, timeSlotLabel } from "@/lib/serviceSchedule";
import styles from "./ordersList.module.css";

export default function OrderSummaryRow({ order, onOpen, isNew = false, layout = "card" }: { layout?: "card" | "list"; isNew?: boolean; order: Order; onOpen: (order: Order) => void }) {
  if (layout === "list") {
    const closed = !!order.cancelledAt || order.paymentStatus === "refunded" || order.status >= 4;
    const task = order.cancelledAt ? "Cancelado" : order.paymentStatus === "refunded" ? "Reembolsado" : order.paymentStatus === "pending" ? (order.paymentMethod === "zelle" && order.zelleProofUrl ? "Revisar comprobante" : "Pendiente de pago") : order.status >= 4 ? "Completado" : !order.confirmedDate ? "Confirmar fecha" : order.status === 0 ? "Preparar pedido" : order.status === 1 ? "En preparación" : order.status === 2 ? (order.fulfillment === "delivery" ? "Coordinar reparto" : "Pendiente de retiro") : "Confirmar entrega";
    const slot = effectiveTimeSlot(order);
    const date = order.confirmedDate || order.pickupDate;
    const parsedDate = date ? new Date(`${date}T12:00:00Z`) : null;
    const dateLabel = parsedDate && Number.isFinite(parsedDate.getTime()) ? new Intl.DateTimeFormat("es-US", { timeZone: "UTC", day: "numeric", month: "short" }).format(parsedDate) : date || "Sin fecha";
    return <button type="button" className={styles.row} data-new={isNew} onClick={() => onOpen(order)} aria-label={`Abrir pedido ${order.orderNum} de ${order.customerName}`}>
      <span className={`${styles.cell} ${styles.customer}`}><span className={styles.identity}><strong>{order.orderNum}</strong>{isNew && <span className={styles.badge}>NUEVO</span>}</span><strong>{order.customerName}</strong>{order.createdAt > 0 && <time className={styles.small} dateTime={new Date(order.createdAt).toISOString()}>Entró {new Intl.DateTimeFormat("es-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(order.createdAt))}</time>}</span>
      <span className={`${styles.cell} ${styles.products}`}><span className={styles.label}>Productos</span><span>{describeItems(order.items)}</span><span className={styles.badge}>{order.cancelledAt ? "Cancelado" : STATUS_LABELS[order.status]}</span></span>
      <span className={styles.cell}><span className={styles.label}>Entrega</span><strong>{order.fulfillment === "delivery" ? "Delivery" : "Pickup"}</strong><span>{dateLabel}</span>{slot && <span className={styles.small}>{timeSlotLabel(slot)}</span>}{!closed && !order.confirmedDate && <span className={styles.attention}>Fecha por confirmar</span>}</span>
      <span className={styles.cell}><span className={styles.label}>Pago / total</span><strong>{fmtCents(order.totalCents)}</strong><span>{order.paymentStatus === "paid" ? "Pagado" : order.paymentStatus === "refunded" ? "Reembolsado" : "Pendiente"}</span><span className={styles.small}>{order.paymentMethod === "zelle" ? "Zelle" : order.paymentMethod === "cash" ? "Efectivo" : order.paymentMethod === "card" ? "Tarjeta" : order.paymentMethod === "apple" ? "Apple Pay" : order.paymentMethod === "google" ? "Google Pay" : "Otro"}</span></span>
      <span className={`${styles.cell} ${styles.next}`}><span className={styles.label}>Gestión pendiente</span><strong className={closed ? undefined : styles.attention}>{task}</strong><span className={styles.open}>Abrir pedido →</span></span>
    </button>;
  }
  return <button type="button" className="card" onClick={() => onOpen(order)} aria-label={`Abrir pedido ${order.orderNum} de ${order.customerName}`} style={{ width: "100%", padding: 16, display: "grid", gap: 7, textAlign: "left", color: "var(--ink)", font: "inherit", cursor: "pointer" }}>
    {isNew && <strong style={{ fontSize: 11, color: "var(--terracotta)" }}>NUEVO</strong>}
    <span style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8 }}><strong>{order.orderNum} · {order.customerName}</strong><strong>{fmtCents(order.totalCents)}</strong></span>
    <span style={{ fontSize: 13 }}>{describeItems(order.items)}</span>
    {order.createdAt > 0 && <time dateTime={new Date(order.createdAt).toISOString()} style={{ fontSize: 12 }}>Entró: {new Intl.DateTimeFormat("es-US", { timeZone: "America/New_York", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(order.createdAt))}</time>}
    <span style={{ fontSize: 12, color: "var(--text-faint)" }}>{order.cancelledAt ? "Cancelado" : STATUS_LABELS[order.status]} · {order.paymentStatus === "paid" ? "Pagado" : order.paymentStatus === "refunded" ? "Reembolsado" : "Pago pendiente"}</span>
    <span style={{ fontSize: 12 }}>{order.fulfillment === "delivery" ? "Delivery" : "Pickup"} · {order.confirmedDate || order.pickupDate || "Sin fecha"}{!order.confirmedDate && " · por confirmar"}</span>
    <span style={{ fontSize: 12, fontWeight: 700, color: "var(--terracotta)" }}>Abrir y gestionar →</span>
  </button>;
}
