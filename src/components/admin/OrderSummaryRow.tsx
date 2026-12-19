"use client";
import type { Order } from "@/lib/types";
import OrderStatusBadge from "./OrderStatusBadge";
import { describeItems, fmtCents } from "@/lib/format";
import { adminOrderAttention, adminPaymentSummary, zelleAwaitingCustomer } from "@/lib/adminOrderAttention";

import { effectiveTimeSlot, serviceDateLabel, timeSlotLabel } from "@/lib/serviceSchedule";
import styles from "./ordersList.module.css";
import { dueText, invoiceCredit } from "@/lib/paymentTerms";

export default function OrderSummaryRow({ order, onOpen, isNew = false, layout = "card", showReceived = false }: { layout?: "card" | "list"; isNew?: boolean; showReceived?: boolean; order: Order; onOpen: (order: Order) => void }) {
  const attention = adminOrderAttention(order);
  const payment = adminPaymentSummary(order);
  const credit = invoiceCredit(order);
  const closed = !!order.cancelledAt || order.paymentStatus === "refunded" || order.status >= 4;
  const slot = effectiveTimeSlot(order);
  const date = order.confirmedDate || order.pickupDate;
  const dateLabel = date ? serviceDateLabel(date, "es", "weekday") : "Sin fecha";
  return <button type="button" className={`${styles.row}${layout === "card" ? ` ${styles.cardRow}` : ""}`} data-new={isNew} onClick={() => onOpen(order)} aria-label={`Abrir pedido ${order.orderNum} de ${order.customerName}`}>
    <span className={`${styles.cell} ${styles.customer}`}><span className={styles.identity}><strong>{order.orderNum}</strong>{zelleAwaitingCustomer(order) && <span className={styles.badge}>EN ESPERA</span>}{isNew && <span className={styles.badge}>NUEVO</span>}</span><strong>{order.customerName}</strong>{order.createdAt > 0 && <time className={`${styles.small}${showReceived ? "" : ` ${styles.received}`}`} dateTime={new Date(order.createdAt).toISOString()}>Entró {new Intl.DateTimeFormat("es-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(order.createdAt))}</time>}</span>
    <span className={`${styles.cell} ${styles.products}`}><span className={styles.label}>Productos</span><span className={styles.productText}>{describeItems(order.items ?? [])}</span><OrderStatusBadge order={order} /></span>
    <span className={`${styles.cell} ${styles.delivery}`}>
      <span className={styles.label}>Entrega</span>
      <span className={styles.serviceDate}>{dateLabel}</span>
      <span className={styles.small}>
        {order.fulfillment === "delivery" ? "A domicilio" : "Retiro"}{slot && ` · ${timeSlotLabel(slot)}`}
      </span>
      {!closed && !order.confirmedDate && <span className={styles.attention}>Fecha por confirmar</span>}
    </span>
    <span className={`${styles.cell} ${styles.payment}`}><span className={styles.label}>Pago / total</span><strong>{fmtCents(order.totalCents)}</strong><span>{payment.label}</span>{payment.dueCents > 0 && <span className={styles.attention}>Por cobrar {fmtCents(payment.dueCents)}</span>}<span className={`${styles.small} ${styles.method}`}>{order.paymentMethod === "zelle" ? "Zelle" : order.paymentMethod === "cash" ? "Efectivo" : order.paymentMethod === "card" ? "Tarjeta" : order.paymentMethod === "apple" ? "Apple Pay" : order.paymentMethod === "google" ? "Google Pay" : "Otro"}</span></span>
    <span className={`${styles.cell} ${styles.next}`}><span className={styles.label}>Siguiente paso</span><strong className={attention.kind === "closed" ? undefined : styles.attention}>{attention.title}</strong>
      {order.wholesale && payment.dueCents > 0 && <span>{dueText(order)}</span>}
      {credit > 0 && <span>Abonado · {fmtCents(credit)}</span>}
      <span className={styles.open}>Abrir pedido →</span></span>
  </button>;
}
