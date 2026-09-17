import { PREPARATION_LABEL, unitLabel, type ProductionPlanRow } from "@/lib/kitchen";

/** Same quantities in a desktop table and an explicitly labelled mobile list. */
export default function ProductionTable({ rows }: { rows: ProductionPlanRow[] }) {
  return <>
    <div className="kitchen-table-wrap" tabIndex={0} role="region" aria-label="Cantidades previstas por producto">
      <table>
        <thead><tr><th scope="col">Producto</th><th scope="col">Total previsto</th><th scope="col">Por revisar</th><th scope="col">Por preparar<br/>confirmadas</th><th scope="col">En preparación</th><th scope="col">Listo / entregado</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.id} className={`kind-${r.kind}`}>
          <th scope="row"><span className="kitchen-kind">{PREPARATION_LABEL[r.kind]}</span>{r.name}{!r.quantitiesComplete && <small> · revisar cantidades</small>}</th>
          <td><b>{r.quantitiesComplete ? r.expected : "—"}</b>{r.quantitiesComplete && r.expected >= 12 && <small>{unitLabel(r.expected)}</small>}</td>
          <td className={r.review > 0 || !r.quantitiesComplete ? "production-review-cell" : undefined}>{r.quantitiesComplete ? r.review : "—"}</td>
          <td><b>{r.quantitiesComplete ? r.pending : "—"}</b></td>
          <td>{r.quantitiesComplete ? r.working : "—"}</td><td>{r.quantitiesComplete ? r.ready : "—"}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="kitchen-product-list" aria-label="Cantidades previstas por producto">
      {rows.map(r => <article key={r.id} className={`kitchen-product kind-${r.kind}`}>
        <header><div><span className="kitchen-kind">{PREPARATION_LABEL[r.kind]}</span><h3>{r.name}</h3></div><div className="kitchen-product-total"><strong>{r.quantitiesComplete ? r.expected : "—"}</strong><span>u previstas</span></div></header>
        {!r.quantitiesComplete && <p className="kitchen-product-warning">Revisar cantidades</p>}
        <dl>
          <div><dt>Por preparar · confirmadas</dt><dd>{r.quantitiesComplete ? r.pending : "—"}</dd></div>
          <div className={r.review > 0 || !r.quantitiesComplete ? "is-review" : undefined}><dt>Por revisar</dt><dd>{r.quantitiesComplete ? r.review : "—"}</dd></div>
          <div><dt>En preparación</dt><dd>{r.quantitiesComplete ? r.working : "—"}</dd></div>
          <div><dt>Listas / entregadas</dt><dd>{r.quantitiesComplete ? r.ready : "—"}</dd></div>
        </dl>
      </article>)}
    </div>
  </>;
}
