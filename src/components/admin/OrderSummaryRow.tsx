"use client";
import type { Order } from "@/lib/types";
import { STATUS_LABELS } from "@/lib/catalog";
import { describeItems, fmtCents } from "@/lib/format";

export default function OrderSummaryRow({ order, onOpen, isNew = false }: { isNew?: boolean; order: Order; onOpen: (order: Order) => void }) {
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
