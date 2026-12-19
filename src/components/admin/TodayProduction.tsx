"use client";
import { useState, type ReactNode } from "react";
import { matchesSlot, timeSlotLabel } from '@/lib/serviceSchedule';
import Link from "next/link";
import { productionFor, STAGE_LABEL } from "@/lib/kitchen";
import { useKitchen } from "@/components/kitchen/useKitchen";
import ProductionSummary from "@/components/kitchen/ProductionSummary";

export default function TodayProduction({ date, compact, title = "Producción de hoy", onOpenOrder }: { date: string; compact?: boolean; title?: string; onOpenOrder?: (id: string) => void }) {
  const kitchen = useKitchen(date);
  const [view, setView] = useState<{ filter: string; slot?: "morning" | "midday" | "unassigned" } | null>(null);
  const data = kitchen.data?.date === date ? kitchen.data : null;
  const production = productionFor(data?.orders ?? [], date);
  const complete = !!data?.complete && production.quantitiesComplete;
  if (compact) {
    if (!data || kitchen.stale) return <small>{kitchen.error || kitchen.stale ? "Revisar cantidades en el obrador" : "Cargando cantidades…"}</small>;
    if (!complete) return <small>Faltan datos para calcular cantidades</small>;
    return <small>Por empezar hoy · {production.bakePending} para horno y {production.frozenPending} congeladas</small>;
  }
  const destination = `/app/obrador?date=${encodeURIComponent(date)}`;
  const undated = data?.orders.filter(o => !o.date && o.status < 4 && o.stage !== "excluded").length ?? 0;
  const ready = production.firm.filter(o => o.stage === "ready").length;
  const transit = production.firm.filter(o => o.stage === "transit").length;
  const selected = (data?.orders ?? []).filter(o => {
    if (!view || o.stage === "excluded") return false;
    if (view.filter === "undated") return !o.date && o.status < 4;
    return o.date === date && (!view.slot || matchesSlot(o.timeSlot, view.slot)) && (view.filter === "all" || o.stage === view.filter);
  });
  function task(filter: string, href: string, children: ReactNode, slot?: "morning" | "midday" | "unassigned") {
    const style = { display: "flex", flexWrap: "wrap" as const, alignItems: "center", justifyContent: "space-between", gap: 8, padding: 12, border: "1px solid var(--line)", borderRadius: 10, fontSize: 13, width: "100%", textAlign: "left" as const, color: "var(--ink)", background: "transparent", cursor: "pointer" };
    return onOpenOrder ? <button type="button" className="card" style={style} onClick={() => setView({ filter, slot })}>{children}</button> : <Link className="card" style={style} href={href}>{children}</Link>;
  }
  return <section className="card today-production" aria-label={title}>
    <header><div><h2>{title}</h2><p>{date} · Nueva York</p></div><Link className="btn btn-primary" href={destination}>Abrir obrador →</Link></header>
    {!data ? <div role="status" className="today-production-status">{kitchen.error || "Cargando producción…"} {kitchen.error && <button className="btn" onClick={kitchen.refresh}>Reintentar</button>}</div> : <>
      {kitchen.stale && <p role="status" className="today-production-status">Última lectura disponible. {kitchen.online ? "Actualizando conexión…" : "Sin conexión."}</p>}
      {!complete && <p role="alert" className="today-production-status">Los totales están ocultos: revisa los productos, cantidades o pedidos pendientes de cargar en el obrador.</p>}
      {!production.forecastQuantitiesComplete && <p role="alert" className="today-production-status">Faltan cantidades o clasificaciones en pedidos por revisar. Compruébalos en el obrador para ver el total previsto.</p>}
      <ProductionSummary production={production} complete={complete} compact />
      <div style={{ display: 'grid', gap: 8 }} aria-label="Producción por franja">{(['morning', 'midday', 'unassigned'] as const).map(slot => { const p = productionFor(data.orders.filter(o => matchesSlot(o.timeSlot, slot)), date); return <div key={slot}>{task("all", `${destination}&slot=${slot}`, <><strong>{timeSlotLabel(slot)}</strong><span>Por empezar: {complete ? p.bakePending : '—'} u horno · {complete ? p.frozenPending : '—'} u congeladas →</span></>, slot)}</div>; })}</div>
      <div className="today-actions">
        {[
          { filter: "review", count: production.review.length, title: "Por revisar hoy", detail: "Incluidos en lo previsto · pendientes de confirmar" },
          { filter: "undated", count: undated, title: "Pedidos sin fecha", detail: "Todas las fechas" },
          { filter: "ready", count: ready, title: "Listos para entregar", detail: "Retiro o salida a reparto" },
          { filter: "transit", count: transit, title: "En reparto", detail: "Entregas de hoy" },
        ].map(item => <div key={item.filter}>{task(item.filter, `${destination}&view=orders&filter=${item.filter}`, <><strong>{item.count}</strong><span>{item.title}<small style={{ display: "block" }}>{item.detail}</small></span><span aria-hidden="true">→</span></>)}</div>)}
      </div>
      {view && onOpenOrder && <section aria-label="Pedidos de producción" style={{ display: "grid", gap: 8, margin: "16px 0" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><h3>Pedidos · {selected.length}</h3><button className="btn" onClick={() => setView(null)}>Ocultar lista</button></div>
        {data.complete === false && <p role="status">Lista parcial: hay pedidos pendientes de cargar en el obrador.</p>}
        {!selected.length && <p>No hay pedidos en esta selección.</p>}
        {selected.map(order => <button type="button" key={order.id} className="btn" onClick={() => onOpenOrder(order.id)} style={{ padding: 14, textAlign: "left", display: "grid", gap: 5 }}><strong>{order.orderNum} · {order.customerName} →</strong><span>{STAGE_LABEL[order.stage]} · {order.fulfillment === "delivery" ? "Delivery" : "Pickup"}</span></button>)}
      </section>}
    </>}
  </section>;
}
