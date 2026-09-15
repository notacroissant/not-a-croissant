import { productionFor, unitLabel } from "@/lib/kitchen";
import "./production-summary.css";

/** The panel and the hub present the exact same production calculation. */
export default function ProductionSummary({ production, complete, compact = false, scope = 'day' }: {
  production: ReturnType<typeof productionFor>; complete: boolean; compact?: boolean; scope?: 'day' | 'slot';
}) {
  return <section className={`production-summary${compact ? " is-compact" : ""}`} aria-label="Resumen de producción">
    {(["bake", "frozen"] as const).map(kind => {
      const rows = production.rows.filter(r => r.kind === kind);
      const total = kind === "bake" ? production.bake : production.frozen;
      const pending = kind === "bake" ? production.bakePending : production.frozenPending;
      const working = rows.reduce((n, r) => n + r.working, 0);
      const ready = rows.reduce((n, r) => n + r.ready, 0);
      return <article className={`production-stat ${kind}`} key={kind}>
        <h3>{kind === "bake" ? "Por preparar · horno" : "Por preparar · congeladas"}</h3>
        <strong>{complete ? pending : "—"}<span>u</span></strong>
        <p>{kind === "bake" ? "Incluye clásicas y rellenas" : "Separar y empaquetar · sin horno"}</p>
        <div className="production-progress"><span>{complete ? working : "—"} en preparación</span><span>{complete ? ready : "—"} listas / entregadas</span></div>
        <footer>{scope === 'day' ? 'Total del día' : 'Total de la franja'} <b>{complete ? total : "—"} u</b>{complete && <small>{unitLabel(total)}</small>}</footer>
      </article>;
    })}
    <p className="production-filled"><b>{complete ? production.filled : "—"} rellenas {scope === 'day' ? 'en el día' : 'en esta franja'}</b> · incluidas en el total de horno.</p>
  </section>;
}
