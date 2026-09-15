"use client";
import Link from "next/link";
import { productionFor } from "@/lib/kitchen";
import { useKitchen } from "@/components/kitchen/useKitchen";
import ProductionSummary from "@/components/kitchen/ProductionSummary";

export default function TodayProduction({ date }: { date: string }) {
  const kitchen = useKitchen(date);
  const data = kitchen.data?.date === date ? kitchen.data : null;
  const production = productionFor(data?.orders ?? [], date);
  const complete = !!data?.complete && production.quantitiesComplete;
  const destination = `/app/obrador?date=${encodeURIComponent(date)}`;
  const undated = data?.orders.filter(o => !o.date && o.status < 4 && o.stage !== "excluded").length ?? 0;
  const ready = production.firm.filter(o => o.stage === "ready").length;
  const transit = production.firm.filter(o => o.stage === "transit").length;
  return <section className="card today-production" aria-label="Producción de hoy">
    <header><div><h2>Producción de hoy</h2><p>{date} · Nueva York</p></div><Link className="btn btn-primary" href={destination}>Abrir obrador →</Link></header>
    {!data ? <div role="status" className="today-production-status">{kitchen.error || "Cargando producción…"} {kitchen.error && <button className="btn" onClick={kitchen.refresh}>Reintentar</button>}</div> : <>
      {kitchen.stale && <p role="status" className="today-production-status">Última lectura disponible. {kitchen.online ? "Actualizando conexión…" : "Sin conexión."}</p>}
      {!complete && <p role="alert" className="today-production-status">Los totales están ocultos: revisa los productos, cantidades o pedidos pendientes de cargar en el obrador.</p>}
      <ProductionSummary production={production} complete={complete} compact />
      <div className="today-actions">
        {[
          { filter: "review", count: production.review.length, title: "Por revisar hoy", detail: "Fuera del total de producción" },
          { filter: "undated", count: undated, title: "Pedidos sin fecha", detail: "Todas las fechas" },
          { filter: "ready", count: ready, title: "Listos para entregar", detail: "Retiro o salida a reparto" },
          { filter: "transit", count: transit, title: "En reparto", detail: "Entregas de hoy" },
        ].map(task => <Link className="card" key={task.filter} href={`${destination}&view=orders&filter=${task.filter}`}><strong>{task.count}</strong><span>{task.title}<small>{task.detail}</small></span><span aria-hidden="true">→</span></Link>)}
      </div>
      <small>El total del día conserva las unidades listas y entregadas. Los números grandes muestran lo que falta empezar.</small>
    </>}
  </section>;
}
