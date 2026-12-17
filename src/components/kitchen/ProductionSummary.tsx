import { productionFor, unitLabel } from "@/lib/kitchen";
import "./production-summary.css";

/** The panel and the hub present the exact same production calculation. */
export default function ProductionSummary({ production, complete, compact = false, scope = 'day' }: {
  production: ReturnType<typeof productionFor>; complete: boolean; compact?: boolean; scope?: 'day' | 'slot';
}) {
  const plannedComplete = complete && production.forecastQuantitiesComplete;
  return <section className={`production-summary${compact ? " is-compact" : ""}`} aria-label="Resumen de producción">
    {(["bake", "frozen"] as const).map(kind => {
      const rows = production.rows.filter(r => r.kind === kind);
      const total = kind === "bake" ? production.bake : production.frozen;
      const pending = kind === "bake" ? production.bakePending : production.frozenPending;
      const review = kind === "bake" ? production.forecastBake : production.forecastFrozen;
      const working = rows.reduce((n, r) => n + r.working, 0);
      const ready = rows.reduce((n, r) => n + r.ready, 0);
      return <article className={`production-stat ${kind}`} key={kind}>
        <h3>{kind === "bake" ? "Horno" : "Congeladas"} · por preparar</h3>
        <strong>{complete ? pending : "—"}<span>u</span></strong>
        <p>{kind === "bake" ? "Incluye clásicas y rellenas" : "Separar y empaquetar · sin horno"}</p>
        <div className="production-progress">
          <span><b>{complete ? working : "—"}</b> en preparación</span>
          <span><b>{complete ? ready : "—"}</b> listas / entregadas</span>
          <span className="production-review-count"><b>{plannedComplete ? review : "—"}</b> por revisar</span>
          <span>Total previsto <b>{plannedComplete ? total + review : "—"} u</b></span>
        </div>
        <footer>{scope === 'day' ? 'Confirmadas en el día' : 'Confirmadas en la franja'} <b>{complete ? total : "—"} u</b>{complete && total >= 12 && <small>{unitLabel(total)}</small>}</footer>
      </article>;
    })}
    <p className="production-filled"><b>Por preparar</b> cuenta solo unidades confirmadas que aún no se empezaron. El total previsto incluye las que faltan por confirmar y las ya preparadas. <b>{plannedComplete ? production.plannedFilled : "—"} rellenas previstas {scope === 'day' ? 'en el día' : 'en esta franja'}</b> · incluidas en el total de horno.</p>
  </section>;
}
