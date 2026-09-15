import type { productionFor } from "@/lib/kitchen";

export default function OrdersOverview({ production: p, complete, onReview }: { production: ReturnType<typeof productionFor>; complete: boolean; onReview: () => void }) {
  const forecastComplete = complete && p.forecastQuantitiesComplete;
  return <section className="kitchen-overview" aria-label="Resumen de pedidos">
    <div><span>Horno · previsto</span><strong>{forecastComplete ? p.bake + p.forecastBake : "—"} <small>u</small></strong><small>{complete ? p.bakePending : "—"} por preparar · confirmadas</small></div>
    <div><span>Congeladas · previstas</span><strong>{forecastComplete ? p.frozen + p.forecastFrozen : "—"} <small>u</small></strong><small>{complete ? p.frozenPending : "—"} por preparar · confirmadas</small></div>
    <button onClick={onReview}><span>Por revisar</span><strong>{p.review.length}</strong><small>Confirmar fecha o preparación →</small></button>
  </section>;
}
