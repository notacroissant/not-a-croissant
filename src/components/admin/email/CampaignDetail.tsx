"use client";

import { useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { CAMPAIGN_STATUS_LABELS, type CampaignDetailResponse, type CampaignRecipient, type CampaignStats, type EmailCampaign } from "@/lib/emailCampaign";
import { emailDate } from "./emailDates";
import styles from "./EmailWorkspace.module.css";

export const audienceLabel = (value: EmailCampaign["audience"]) => value === "all" ? "Español e inglés" : value === "es" ? "Solo español" : "Solo inglés";
export const statusTone = (value: EmailCampaign["status"]) => value === "completed" ? "good" : ["attention", "paused"].includes(value) ? "warn" : ["sending", "preparing", "scheduled"].includes(value) ? "active" : "";
const recipientLabels: Record<CampaignRecipient["status"], string> = { pending: "Pendiente", queued: "En cola", sending: "En proceso", sent: "Aceptado por el proveedor", delivered: "Entrega confirmada", failed: "Falló", unknown: "Envío sin confirmar", disabled: "Desactivado", suppressed: "Excluido" };

export function CampaignMetrics({ stats, complete = true }: { stats: CampaignStats; complete?: boolean }) {
  const items: [keyof CampaignStats, string][] = [["total", "Destinatarios"], ["sent", "Aceptados por el proveedor"], ["delivered", "Entregas confirmadas"], ["queued", "En cola"], ["opened", "Aperturas registradas"], ["clicked", "Clics registrados"], ["failed", "Fallos / rebotes"], ["unsubscribed", "Bajas desde esta campaña"]];
  return <div className={styles.detailMetrics}>{items.map(([key, label]) => <div className={styles.detailMetric} key={key}><strong>{key === "total" && !complete ? "≥ " : ""}{stats[key].toLocaleString("es-US")}</strong><span>{label}</span></div>)}</div>;
}

export default function CampaignDetail({ data, loading, error, busy, page, onBack, onAction, onEdit, onReview, onPrevious, onNext }: {
  data: CampaignDetailResponse; loading: boolean; error: string; busy: boolean; page: number;
  onBack: () => void; onAction: (action: "pause" | "resume" | "cancel" | "process" | "refresh") => Promise<boolean>;
  onEdit: () => void; onReview: () => void; onPrevious: () => void; onNext: () => void;
}) {
  const [cancelling, setCancelling] = useState(false), [resuming, setResuming] = useState(false);
  const campaign = data.campaign, stats = data.stats;
  const progress = data.statsComplete && campaign.buildComplete && stats.total > 0 ? Math.max(0, Math.min(100, Math.round((stats.total - stats.queued) / stats.total * 100))) : null;
  const cancellable = ["scheduled", "preparing", "sending", "paused", "attention"].includes(campaign.status);
  return <div className={styles.stack}>
    <button className={`${styles.textButton} ${styles.back}`} onClick={onBack}>← Todas las campañas</button>
    <header className={styles.sectionHead}><div><span className={styles.eyebrow}>Detalle de campaña</span><h3>{campaign.name}</h3><div className={styles.recordMeta}><span className={styles.badge} data-tone={statusTone(campaign.status)}>{CAMPAIGN_STATUS_LABELS[campaign.status]}</span><small>{audienceLabel(campaign.audience)}</small></div><p>{campaign.scheduledAt ? `Programada a partir de ${emailDate(campaign.scheduledAt)} · Nueva York` : `Creada: ${emailDate(campaign.createdAt)} · Nueva York`}</p></div><div className={styles.actions}>
      {campaign.status === "draft" && <><button className={styles.button} disabled={busy} onClick={onEdit}>Editar borrador</button><button className={styles.primary} disabled={busy} onClick={onReview}>Revisar envío</button></>}
      {["scheduled", "preparing", "sending"].includes(campaign.status) && <button className={styles.button} disabled={busy} onClick={() => void onAction("pause")}>Pausar</button>}
      {["paused", "attention"].includes(campaign.status) && <button className={styles.primary} disabled={busy} onClick={() => setResuming(true)}>Reanudar</button>}
      {["preparing", "sending"].includes(campaign.status) && <button className={styles.button} disabled={busy} onClick={() => void onAction("process")}>Continuar procesamiento</button>}
      {campaign.status !== "draft" && <button className={styles.button} disabled={busy} onClick={() => void onAction("refresh")}>Comprobar entregas</button>}
      {cancellable && <button className={styles.danger} disabled={busy} onClick={() => setCancelling(true)}>Cancelar campaña</button>}
    </div></header>
    {error && !cancelling && !resuming && <p className={styles.error} role="alert">{error}</p>}
    {campaign.error && <p className={styles.warning}>{campaign.error}</p>}
    {loading && <p role="status" className={styles.hint}>Actualizando estado…</p>}
    {campaign.status === "draft" ? <p className={styles.notice}>Este borrador no ha enviado correos. Puedes editarlo y revisar los destinatarios antes de confirmar.</p> : <>
      {!campaign.buildComplete && <p className={styles.notice}>Se está preparando la lista. Los recuentos de destinatarios todavía pueden aumentar.</p>}
      {progress !== null && <div><div className={styles.sectionHead}><span className={styles.hint}>Progreso de procesamiento</span><span className={styles.hint}>{progress}%</span></div><div className={styles.progress} role="progressbar" aria-label="Progreso de procesamiento" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div></div>}
      {campaign.status === "paused" && <p className={styles.notice}>Los siguientes lotes están en pausa. Un correo que ya estaba en proceso puede terminar de enviarse.</p>}
      {campaign.status === "cancelled" && <p className={styles.notice}>La campaña está cancelada. Los correos que ya se enviaron se mantienen en el historial.</p>}
    </>}
    <CampaignMetrics stats={stats} complete={data.statsComplete} />
    {(stats.unknown > 0 || stats.suppressed > 0) && <p className={styles.notice}>{stats.unknown > 0 ? `${stats.unknown} envíos sin confirmar requieren revisión. ` : ""}{stats.suppressed > 0 ? `${stats.suppressed} destinatarios excluidos antes del envío.` : ""}</p>}
    <div className={styles.definition}><p>Los aceptados incluyen las entregas confirmadas: no se suman entre sí. La entrega confirmada no garantiza que el correo esté en la bandeja principal.</p><p>Aperturas y clics son señales reportadas por el servicio de correo y pueden incluir actividad automática. Un cero significa que no hay eventos registrados, no que nadie lo haya leído.</p><p>Los enlaces a la tienda llevan la campaña a Analítica web. Allí se miden las visitas que aceptan analítica; aquí no se atribuyen ventas que no se hayan comprobado.</p></div>
    {campaign.status !== "draft" && <section className={styles.card}><div className={styles.sectionHead}><div><h3>Destinatarios y estado</h3><p>Detalle individual para revisar incidencias sin repetir toda la campaña.</p></div></div>
      {!data.recipients.length ? <p className={styles.hint}>Aún no hay destinatarios en esta página.</p> : <div>{data.recipients.map(row => <div className={styles.recipient} key={row.id}><div><strong>{row.email}</strong><small>{row.locale === "es" ? "Español" : "English"} · {row.attempts} {row.attempts === 1 ? "intento" : "intentos"}{row.sentAt ? ` · ${emailDate(row.sentAt)}` : ""}</small>{row.error && <small>{row.error}</small>}{row.bouncedAt && <small>Rebote registrado: {emailDate(row.bouncedAt)}</small>}{row.unsubscribedAt && <small>Baja registrada: {emailDate(row.unsubscribedAt)}</small>}</div><span className={styles.badge} data-tone={row.status === "delivered" ? "good" : ["failed", "unknown"].includes(row.status) ? "warn" : ""}>{recipientLabels[row.status]}</span></div>)}</div>}
      {(page > 1 || data.nextCursor) && <div className={styles.pagination}><button className={styles.button} disabled={loading || page === 1} onClick={onPrevious}>Anterior</button><span>Página {page}</span><button className={styles.button} disabled={loading || !data.nextCursor} onClick={onNext}>Siguiente</button></div>}
    </section>}
    <Sheet open={cancelling || resuming} onClose={() => { if (!busy) { setCancelling(false); setResuming(false); } }} title={cancelling ? "Cancelar esta campaña" : "Reanudar esta campaña"} footer={<div className={`${styles.workspace} ${styles.actions}`}><button className={styles.button} disabled={busy} onClick={() => { setCancelling(false); setResuming(false); }}>Volver</button><button className={cancelling ? styles.danger : styles.primary} disabled={busy} onClick={async () => { if (await onAction(cancelling ? "cancel" : "resume")) { setCancelling(false); setResuming(false); } }}>{busy ? "Guardando…" : cancelling ? "Confirmar cancelación" : "Confirmar reanudación"}</button></div>}>
      <div className={`${styles.workspace} ${styles.review}`}><h3>{campaign.name}</h3><p>{cancelling ? "Se detendrán los siguientes lotes. Los correos ya aceptados por el proveedor y los que estén en proceso no pueden retirarse." : "Continuará el procesamiento de los destinatarios pendientes, respetando las bajas y los envíos ya registrados."}</p>{error && <p className={styles.error} role="alert">{error}</p>}</div>
    </Sheet>
  </div>;
}
