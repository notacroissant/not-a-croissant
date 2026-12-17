import type { productionFor } from "@/lib/kitchen";

export default function OrdersOverview({ production: p, complete, onReview }: { production: ReturnType<typeof productionFor>; complete: boolean; onReview: () => void }) {
  const forecastComplete = complete && p.forecastQuantitiesComplete;
  return <section className="kitchen-overview" aria-label="Resumen de pedidos">
    <div><span>Horno · por preparar</span><strong>{complete ? p.bakePending : "—"} <small>u</small></strong><small>Total previsto · {forecastComplete ? p.bake + p.forecastBake : "—"} u</small></div>
    <div><span>Congeladas · por preparar</span><strong>{complete ? p.frozenPending : "—"} <small>u</small></strong><small>Total previsto · {forecastComplete ? p.frozen + p.forecastFrozen : "—"} u</small></div>
    <button onClick={onReview}><span>Por revisar</span><strong>{p.review.length}</strong><small>Confirmar fecha o autorizar preparación →</small></button>
  </section>;
}
