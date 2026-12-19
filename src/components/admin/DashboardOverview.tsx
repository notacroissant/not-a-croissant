"use client";
import DailyBrief from "./DailyBrief";
import { useEffect, useMemo, useState } from "react";
import { porCobrar } from "@/lib/porCobrar";
import { isTestOrder } from "@/lib/kitchen";
import { dailySales } from "@/lib/dailySales";
import { fmtCentsShort } from "@/lib/money";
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

type SalesState = "partial" | "complete" | "unavailable";

function SalesSnapshot({ orders, state, go }: { orders: Order[]; state: SalesState; go: (s: Section) => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  const sales = useMemo(() => dailySales(orders, now), [orders, now]);
  const wholesale = useMemo(() => porCobrar(orders.filter(o => o.wholesale && !isTestOrder(o, o.adminNote || ""))).totalCents, [orders]);
  if (state === "unavailable") return null;
  return <section className={styles.sales} aria-label="Resumen de cobros">
    <header><h2>Cobros</h2><button type="button" onClick={() => go("ventas")}>Ver ventas →</button></header>
    {state === "partial" && <p role="status"><strong>Vista parcial</strong> · Solo pedidos cargados. Amplía el historial en Ventas.</p>}
    <dl>
      <div><dt>Hoy</dt><dd>{fmtCentsShort(sales.day)}</dd></div>
      <div><dt>Últimos 7 días</dt><dd>{fmtCentsShort(sales.lastSeven)}</dd></div>
      <div><dt>Este mes</dt><dd>{fmtCentsShort(sales.month)}</dd></div>
    </dl>
    <button className={styles.receivable} type="button" onClick={() => go("pagos")}>
      <span>Por cobrar · todas las fechas <strong>{fmtCentsShort(sales.due)}</strong></span>
      <span>Particulares {fmtCentsShort(sales.due - wholesale)} · Mayoristas {fmtCentsShort(wholesale)}</span>
    </button>
    {sales.undated > 0 ? <p>Pagos sin fecha excluidos de los períodos · {sales.undated}</p> :
      state === "complete" && <p>Los 7 anteriores · <b>{fmtCentsShort(sales.priorSeven)}</b></p>}
    <small>Fecha de cobro en Nueva York · Incluye propinas y descuenta devoluciones.</small>
  </section>;
}

export function HoyTab({ orders, go, onNewOrder, onOrdersView, preorderCount, whatsappUnread, salesState = "unavailable" }: {
  orders: Order[];
  salesState?: SalesState;
  go: (section: Section, hash?: string) => void;
  onNewOrder?: () => void;
  onOrdersView: (filter: OrderListFilter) => void;
  preorderCount: number;
  whatsappUnread: number;
}) {
  const { abierta } = useConfigTienda();
  const today = useKitchenToday();
  const tomorrow = today && new Date(Date.parse(today + "T00:00:00Z") + 86400000).toISOString().slice(0, 10);
  const coordinate = orders.filter(needsCoordination).length;
  const payments = orders.filter(needsPaymentReview).length;
  const waitingProof = orders.filter(awaitingCustomerProof).length;
  const deliveries = orders.filter(awaitsHandoff);
  const dueToday = deliveries.filter(o => (o.confirmedDate || o.pickupDate) === today);
  const deliveryToday = dueToday.filter(o => o.fulfillment === "delivery").length;
  const dayLabel = today && new Date(today + "T12:00:00Z").toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long", timeZone: "America/New_York" });
  const tasks = [
    { key: "coordinate", title: "Revisar pedidos", detail: "Direcciones y fechas", count: coordinate, icon: "calendar" as const, open: () => onOrdersView("coordinate") },
    { key: "payments", title: "Revisar cobros", detail: "Pagos, saldos y devoluciones", count: payments, icon: "card" as const, open: () => go("pagos") },
    { key: "messages", title: "WhatsApp", detail: "Conversaciones por atender", count: whatsappUnread, icon: "chat" as const, open: () => go("whatsapp") },
    { key: "requests", title: "Consultas web", detail: "Solicitudes por responder", count: preorderCount, icon: "mail" as const, open: () => go("solicitudes") },
  ];
  return <div className={styles.home}>
    <BackupStatus compact />
    <div className={styles.store}>
      <strong>{dayLabel}</strong>
      <button type="button" data-open={abierta} onClick={() => go("disponibilidad")}>
        Tienda {abierta ? "abierta" : "cerrada"} <Icon name="chevronRight" size={14} />
      </button>
    </div>
    <header className={styles.heading}><h2>Por atender</h2><span>Pendientes de todas las fechas</span></header>
    <section className={styles.priorities} aria-label="Tareas pendientes">{tasks.map(task => <button type="button" className={styles.task} key={task.key} data-empty={task.count === 0} onClick={task.open}><span><Icon name={task.icon} size={20} /><b>{task.count}</b></span><strong>{task.title}</strong><small>{task.detail}</small></button>)}</section>
    {waitingProof > 0 && <p className={styles.hint} role="status"><strong>{waitingProof} {waitingProof === 1 ? "pedido Zelle espera" : "pedidos Zelle esperan"} comprobante del cliente.</strong> Aún no requieren revisión de cobro ni deben pasar al obrador. <button type="button" className="btn-link" onClick={() => onOrdersView("waiting")}>Ver pedidos en espera</button></p>}
    <header className={styles.heading}><h2>Trabajo del día</h2>
      {tomorrow && <Link className={styles.tomorrow} href={`/app/obrador?date=${tomorrow}&view=production`} prefetch={false}>Mañana · {tomorrow.slice(5).split("-").reverse().join("/")} →</Link>}
    </header>
    <section className={styles.workflow} aria-label="Preparar y entregar">
      <button type="button" onClick={() => go("produccion")}><Icon name="flame" size={22} /><span><strong>Preparar en el obrador</strong>
        {today && <TodayProduction compact date={today} />}</span><Icon name="chevronRight" size={16} /></button>
      <button type="button" onClick={() => go("entregas")}><Icon name="truck" size={22} /><span><strong>Entregar · {deliveries.length} en total</strong>
        <small>Listos o en reparto para hoy · {deliveryToday} a domicilio y {dueToday.length - deliveryToday} para retiro</small></span><Icon name="chevronRight" size={16}/></button>
    </section>
    <nav className={styles.quick} aria-label="Accesos rápidos">
      {onNewOrder && <button type="button" onClick={onNewOrder}><Icon name="plus" size={18}/>Nuevo pedido</button>}
      <button type="button" onClick={() => go("gastos","nuevo-gasto")}><Icon name="note" size={18}/>Registrar gasto</button>
      <button type="button" onClick={() => go("disponibilidad")}><Icon name="calendar" size={18}/>Calendario</button>
    </nav>
    <SalesSnapshot orders={orders} state={salesState} go={go} />
    <DailyBrief />
    <details className={styles.preferences}><summary>Avisos en este dispositivo</summary><PushToggle /></details>
  </div>;
}
