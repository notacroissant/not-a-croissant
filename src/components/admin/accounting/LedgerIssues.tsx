"use client";

import { useState } from "react";
import type { LedgerIssue } from "@/lib/accounting";
import { newYorkDateTime } from "@/lib/paymentDate";
import { dateLabel } from "./workspaceFormat";
import type { Mutation } from "./workspaceTypes";
import styles from "./accounting.module.css";

type Props = { issues: LedgerIssue[]; busy: boolean; run: Mutation; onReviewUnassigned: () => void };

function ReviewBatch({ issues, busy, run }: Omit<Props, "onReviewUnassigned">) {
  const [confirm, setConfirm] = useState(false);
  if (!issues.every(i => i.reviewVersion)) return null;
  const label = issues.length === 1 ? "Marcar como revisado" : "Marcar " + issues.length + " como revisados";
  if (!confirm) return <button type="button" className="btn" disabled={busy} onClick={() => setConfirm(true)}>{label}</button>;
  return <div className={styles.details}>
    <p>Los avisos seleccionados pasarán al historial. Podrás volver a mostrarlos. Los controles de cierre y los importes se mantienen.</p>
    <div className={styles.actions}>
      <button type="button" className="btn" disabled={busy} onClick={() => setConfirm(false)}>Cancelar</button>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={async () => {
        const items = issues.map(({ id, reviewVersion }) => ({ id, reviewVersion }));
        if (await run({ action: "review-issues", reviewed: true, items })) setConfirm(false);
      }}>Confirmar revisión ({issues.length})</button>
    </div>
  </div>;
}

export function LedgerIssues({ issues, busy, run, onReviewUnassigned }: Props) {
  const pending = issues.filter(i => !i.reviewedAt);
  const history = issues.filter(i => i.reviewedAt).sort((a, b) => b.reviewedAt! - a.reviewedAt!);
  const batch = pending.slice(0, 100);
  const row = (issue: LedgerIssue) => <div key={issue.id} className={styles.issue}>
    <div>
      {issue.reviewedAt && <p className={styles.caption}>Revisado el {dateLabel(newYorkDateTime(issue.reviewedAt).slice(0, 10))}</p>}
      <p>{issue.message}</p>
      {issue.orderId
        ? <a href={`/app/admin?s=pedidos&q=${encodeURIComponent(issue.orderId)}`}>Ver pedidos →</a>
        : <button type="button" className={styles.link} onClick={onReviewUnassigned}>Revisar movimientos →</button>}
    </div>
    {issue.reviewVersion && (!!issue.reviewedAt || pending.length > 1) &&
      <button type="button" className={styles.link} disabled={busy} onClick={() => void run({
        action: "review-issues", reviewed: !issue.reviewedAt, items: [{ id: issue.id, reviewVersion: issue.reviewVersion }],
      })}>{issue.reviewedAt ? "Volver a pendientes" : "Marcar revisado"}</button>}
  </div>;
  return <>
    {pending.length > 0 && <section className={styles.card} aria-label="Avisos pendientes">
      <h3>Necesita revisión · {pending.length}</h3>
      <p className={styles.caption}>Marca solo lo que ya comprobaste. Si cambia un aviso volverá a aparecer.</p>
      {pending.length > batch.length && <p>Se muestran los primeros {batch.length} avisos.</p>}
      <ReviewBatch key={batch.map(i => i.reviewVersion).join("-")} issues={batch} run={run} busy={busy} />
      {batch.map(row)}
    </section>}
    {history.length > 0 && <details className={styles.details}>
      <summary>Historial de avisos revisados ({history.length})</summary>
      <p className={styles.caption}>Estos avisos ya se revisaron. El cierre sigue pendiente hasta que se resuelvan las diferencias en los registros.</p>
      {history.map(row)}
    </details>}
  </>;
}
