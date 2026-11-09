"use client";
import DailyBrief from "./DailyBrief";
import { useState } from "react";
import Link from "next/link";
import PushToggle from "@/components/portal/PushToggle";
import Icon from "@/components/ui/Icon";
import TodayProduction from "./TodayProduction";
import { useKitchenToday } from "@/components/kitchen/useKitchenToday";
import type { Section } from "@/lib/panelNav";
import type { Order } from "@/lib/types";
import type { OrderListFilter } from "./OrdersList";
import { awaitsHandoff, needsCoordination, needsPaymentReview, awaitingCustomerProof } from "@/lib/adminWorkQueues";
import BackupStatus from "./BackupStatus";
import { useConfigTienda } from "./useConfigTienda";
import styles from "./dailyWork.module.css";

export function ProductionTab({ onOpenOrder }: { onOpenOrder: (id: string) => void }) {
  const today = useKitchenToday();
  const [selected, setSelected] = useState("");
  const date = selected || today;
  if (!date) return <p role="status">Cargando fecha…</p>;
  return (
    <>
      <label className="card" style={{ padding: 16 }}>
        Fecha de producción{" "}
        <input type="date" value={date} onChange={(event) => setSelected(event.target.value)} />
      </label>
      <TodayProduction date={date} title="Producción del día" onOpenOrder={onOpenOrder} />
      <Link className="btn" href={`/app/obrador?date=${encodeURIComponent(date)}&view=production`}>
        Abrir planificación completa →
      </Link>
    </>
  );
}

export function HoyTab({ orders, go, onOrdersView, preorderCount, whatsappUnread }: {
  orders: Order[];
  go: (section: Section) => void;
  onOrdersView: (filter: OrderListFilter) => void;
  preorderCount: number;
  whatsappUnread: number;
}) {
  const { abierta } = useConfigTienda();
  const coordinate = orders.filter(needsCoordination).length;
  const payments = orders.filter(needsPaymentReview).length;
  const waitingProof = orders.filter(awaitingCustomerProof).length;
  const deliveries = orders.filter(awaitsHandoff).length;
  const tasks = [
    { key: "coordinate", title: "Coordinar pedidos", detail: "Direcciones y fechas", count: coordinate, icon: "calendar" as const, open: () => onOrdersView("coordinate") },
    { key: "payments", title: "Revisar cobros", detail: "Pagos, saldos y devoluciones", count: payments, icon: "card" as const, open: () => go("pagos") },
    { key: "messages", title: "WhatsApp", detail: "Conversaciones por atender", count: whatsappUnread, icon: "chat" as const, open: () => go("whatsapp") },
    { key: "requests", title: "Consultas web", detail: "Solicitudes por responder", count: preorderCount, icon: "mail" as const, open: () => go("solicitudes") },
  ];
  return <div className={styles.home}>
    <DailyBrief />
    <BackupStatus compact />
    <div className={styles.store}><strong>Tienda {abierta ? "abierta" : "cerrada"}</strong><button onClick={() => go("disponibilidad")}>Calendario y apertura →</button></div>
    <header className={styles.heading}><h2>Por atender</h2><p>Elige una tarea para abrir su lista de trabajo.</p></header>
    <section className={styles.priorities} aria-label="Tareas pendientes">{tasks.map(task => <button type="button" className={styles.task} key={task.key} data-empty={task.count === 0} onClick={task.open}><span><Icon name={task.icon} size={20} /><b>{task.count}</b></span><strong>{task.title}</strong><small>{task.detail}</small></button>)}</section>
    {waitingProof > 0 && <p className={styles.hint} role="status"><strong>{waitingProof} {waitingProof === 1 ? "pedido Zelle espera" : "pedidos Zelle esperan"} comprobante del cliente.</strong> Aún no requieren revisión de cobro ni deben pasar al obrador. <button type="button" className="btn-link" onClick={() => onOrdersView("waiting")}>Ver pedidos en espera</button></p>}
    <section className={styles.workflow} aria-label="Preparar y entregar">
      <button onClick={() => go("produccion")}><Icon name="flame" size={22} /><span><strong>Preparar</strong><small>Cantidades por fecha y acceso al obrador</small></span><span aria-hidden="true">→</span></button>
      <button onClick={() => go("entregas")}><Icon name="truck" size={22} /><span><strong>Entregar · {deliveries}</strong><small>Listos para retirar y en reparto</small></span><span aria-hidden="true">→</span></button>
    </section>
    <p className={styles.hint}>Los conteos de pedidos corresponden a los datos cargados. Incluyen pendientes de días anteriores.</p>
    <details className={styles.preferences}><summary>Avisos en este dispositivo</summary><PushToggle /></details>
  </div>;
}
