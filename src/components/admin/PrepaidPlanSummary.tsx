"use client";
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { fmtCents } from "@/lib/format";
import { prepaidDateLabel } from "@/lib/prepaidPlan";
import type { Order } from "@/lib/types";
import type { PrepaidPlanAllocation } from "@/lib/prepaidPlan";

/** Four bounded subscriptions keep delivery/payment state current after edits or refunds. */
export default function PrepaidPlanSummary({ plan, currentId, onOpen }: {
  plan: PrepaidPlanAllocation; currentId: string; onOpen: (id: string) => void;
}) {
  const [orders, setOrders] = useState<Record<string, Order | null>>({});
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const ids = plan.deliveries.map(d => d.orderId).join(",");
  useEffect(() => {
    setOrders({}); setError(false);
    const stops = ids.split(",").map(id => onSnapshot(doc(db, "orders", id), snapshot => {
      setOrders(previous => ({ ...previous, [id]: snapshot.exists() ? { ...snapshot.data(), id } as Order : null }));
    }, () => setError(true)));
    return () => stops.forEach(stop => stop());
  }, [ids, attempt]);
  const loaded = !error && plan.deliveries.every(d => orders[d.orderId]);
  const delivered = Object.values(orders).filter(o => o && !o.cancelledAt && o.status === 4).length;
  return <section className="card" aria-label="Entregas vinculadas" style={{ padding: 14, marginBottom: 14, display: "grid", gap: 10 }}>
    <strong>Entrega {plan.deliveryNumber} de {plan.deliveryCount} · paquete prepagado</strong>
    <p style={{ margin: 0, fontSize: 13 }}>Pago inicial único: {fmtCents(plan.paidTotalCents)}. Asignado a este pedido: {fmtCents(plan.allocatedCents)}. No es propina.</p>
    {plan.deliveries[0] && <button className="btn" type="button" onClick={() => onOpen(plan.deliveries[0].orderId)} disabled={currentId === plan.deliveries[0].orderId} style={{ minHeight: 44 }}>Pago y comprobante · primera orden {plan.deliveries[0].orderNum}</button>}
    {loaded && <p style={{ margin: 0, fontSize: 13 }}>{delivered} de {plan.deliveryCount} entregas completadas</p>}
    {error && <p role="alert">No se pudieron actualizar las entregas. <button type="button" className="btn" onClick={() => setAttempt(n => n + 1)}>Reintentar</button></p>}
    <ol style={{ paddingLeft: 22, margin: 0, display: "grid", gap: 8 }}>
      {plan.deliveries.map(d => {
        const o = orders[d.orderId];
        return <li key={d.orderId}><button type="button" className="btn" onClick={() => onOpen(d.orderId)} disabled={d.orderId === currentId} aria-current={d.orderId === currentId ? "true" : undefined} style={{ minHeight: 44, width: "100%", textAlign: "left", display: "grid", gap: 4, padding: 10 }}>
          <span>{d.orderNum} · {prepaidDateLabel(o?.confirmedDate || o?.pickupDate || d.date)}</span>
          <span style={{ fontSize: 12 }}>{error ? "Estado sin actualizar" : o ? `${o.cancelledAt ? "Cancelado" : o.status === 4 ? "Entregado" : "Por entregar"} · ${o.paymentStatus === "paid" ? "Pagado" : o.paymentStatus === "refunded" ? "Reembolsado" : "Revisar pago"}` : orders[d.orderId] === null ? "Pedido no disponible" : "Cargando estado…"}</span>
        </button></li>;
      })}
    </ol>
    <small>Cambiar una fecha o cancelar una entrega no modifica las demás ni genera otra semana. Revisa los reembolsos por pedido.</small>
  </section>;
}
