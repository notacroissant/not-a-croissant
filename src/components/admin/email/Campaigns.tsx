"use client";

import { useEffect, useRef, useState } from "react";
import Icon from "@/components/ui/Icon";
import Sheet from "@/components/ui/Sheet";
import { CAMPAIGN_STATUS_LABELS, emptyCampaignContent, validateCampaignForSend, type EmailCampaign, type CampaignDetailResponse, type CampaignListResponse, type EmailHealth } from "@/lib/emailCampaign";
import CampaignEditor, { type CampaignDraft } from "./CampaignEditor";
import CampaignDetail, { audienceLabel, statusTone } from "./CampaignDetail";
import type { SubscriberListResponse } from "./Subscribers";
import { emailDate, newYorkInput, parseNewYorkInput } from "./emailDates";
import { errorMessage, type EmailRequest } from "./emailClient";
import styles from "./EmailWorkspace.module.css";

const fingerprint = (draft: CampaignDraft) => JSON.stringify({ name: draft.name, audience: draft.audience, content: draft.content });
const toDraft = (campaign: EmailCampaign): CampaignDraft => ({ id: campaign.id, name: campaign.name, audience: campaign.audience, content: structuredClone(campaign.content), expectedVersion: campaign.version });

export default function Campaigns({ request, response, visible, newDraftNonce, selectedCampaignId, onChanged, onCloseCampaign }: {
  request: EmailRequest; response: CampaignListResponse | null; visible: boolean;
  newDraftNonce: number; selectedCampaignId: string | null; onChanged: () => void; onCloseCampaign?: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<CampaignDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailCursors, setDetailCursors] = useState<(string | null)[]>([null]);
  const [detailRevision, setDetailRevision] = useState(0);
  const [more, setMore] = useState<EmailCampaign[]>([]), [moreCursor, setMoreCursor] = useState<string | null>(null), [moreLoaded, setMoreLoaded] = useState(false), [moreBusy, setMoreBusy] = useState(false);
  const [filter, setFilter] = useState("all");
  const [draft, setDraft] = useState<CampaignDraft | null>(null), [saved, setSaved] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [review, setReview] = useState<EmailCampaign | null>(null), [reviewAudience, setReviewAudience] = useState<SubscriberListResponse | null>(null), [reviewLoading, setReviewLoading] = useState(false);
  const [sendMode, setSendMode] = useState<"now" | "scheduled">("now"), [scheduledLocal, setScheduledLocal] = useState("");
  const [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const working = useRef(false), latestDraft = useRef(draft), latestSaved = useRef(saved), newNonceSeen = useRef(0), reviewGeneration = useRef(0);
  const cursor = detailCursors[detailCursors.length - 1];
  const dirty = !!draft && fingerprint(draft) !== saved;
  const health: EmailHealth | undefined = response?.health;
  useEffect(() => { latestDraft.current = draft; latestSaved.current = saved; }, [draft, saved]);
  useEffect(() => {
    if (!newDraftNonce || newNonceSeen.current === newDraftNonce) return;
    newNonceSeen.current = newDraftNonce;
    const current = latestDraft.current;
    if (!current || fingerprint(current) === latestSaved.current) {
      const fresh = { id: crypto.randomUUID(), name: "", audience: "all" as const, content: emptyCampaignContent() };
      setDraft(fresh); setSaved("");
    }
    setEditorOpen(true); setError(""); setNotice(""); setReview(null);
  }, [newDraftNonce]);
  useEffect(() => {
    if (selectedCampaignId) { setSelected(selectedCampaignId); setDetailCursors([null]); setDetailRevision(value => value + 1); }
  }, [selectedCampaignId]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect(() => {
    if (!selected || !visible) return;
    const controller = new AbortController();
    setDetailLoading(true);
    const params = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    void request<CampaignDetailResponse>(`/api/admin/email/campaigns/${encodeURIComponent(selected)}${params}`, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) { setDetail(result); setError(""); }
    }).catch(reason => { if (!controller.signal.aborted) setError(errorMessage(reason)); }).finally(() => { if (!controller.signal.aborted) setDetailLoading(false); });
    return () => controller.abort();
  }, [request, selected, visible, cursor, detailRevision]);
  const ongoing = !!detail && ["scheduled", "preparing", "sending"].includes(detail.campaign.status);
  useEffect(() => {
    if (!visible || !selected || !ongoing || editorOpen || review) return;
    const timer = setInterval(() => { if (document.visibilityState !== "hidden" && !working.current) setDetailRevision(value => value + 1); }, 15_000);
    return () => clearInterval(timer);
  }, [visible, selected, ongoing, editorOpen, review]);

  async function loadMore() {
    const nextCursor = moreLoaded ? moreCursor : response?.nextCursor;
    if (!nextCursor || moreBusy) return;
    setMoreBusy(true); setError("");
    try {
      const result = await request<CampaignListResponse>(`/api/admin/email/campaigns?cursor=${encodeURIComponent(nextCursor)}`);
      setMore(previous => [...new Map([...previous, ...result.campaigns].map(campaign => [campaign.id, campaign])).values()]);
      setMoreCursor(result.nextCursor); setMoreLoaded(true);
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setMoreBusy(false); }
  }

  async function saveDraft(): Promise<EmailCampaign | null> {
    if (!draft || working.current) return null;
    working.current = true; setBusy(true); setError("");
    try {
      const result = await request<{ campaign: EmailCampaign }>("/api/admin/email/campaigns", { body: draft });
      const next = toDraft(result.campaign);
      setDraft(next); setSaved(fingerprint(next));
      setNotice("Borrador guardado."); onChanged();
      return result.campaign;
    } catch (reason) { setError(errorMessage(reason)); return null; }
    finally { working.current = false; setBusy(false); }
  }

  async function openReview(campaign: EmailCampaign) {
    try { validateCampaignForSend(campaign); } catch (reason) { setError(errorMessage(reason)); return; }
    const generation = ++reviewGeneration.current;
    setError(""); setConfirmed(false); setSendMode("now"); setScheduledLocal(newYorkInput(Date.now() + 3_600_000));
    setReview(campaign); setEditorOpen(false); setReviewAudience(null); setReviewLoading(true);
    try {
      const result = await request<SubscriberListResponse>(`/api/admin/email/subscribers?status=active&locale=${campaign.audience}&limit=1`);
      if (generation === reviewGeneration.current) setReviewAudience(result);
    } catch (reason) { if (generation === reviewGeneration.current) setError(errorMessage(reason)); }
    finally { if (generation === reviewGeneration.current) setReviewLoading(false); }
  }

  async function reviewDraft() {
    if (!draft || working.current) return;
    try { validateCampaignForSend(draft); } catch (reason) { setError(errorMessage(reason)); return; }
    const campaign = await saveDraft();
    if (campaign) await openReview(campaign);
  }

  function editCampaign(campaign: EmailCampaign) {
    if (dirty && draft?.id !== campaign.id && !window.confirm("Tienes cambios sin guardar en otra campaña. ¿Quieres descartarlos y abrir este borrador?")) return;
    if (draft?.id !== campaign.id || !dirty) { const next = toDraft(campaign); setDraft(next); setSaved(fingerprint(next)); }
    setEditorOpen(true); setError("");
  }

  async function sendCampaign() {
    if (!review || !confirmed || working.current || !reviewAudience?.countsComplete || reviewLoading) return;
    let scheduledAt: number | undefined;
    if (sendMode === "scheduled") {
      try {
        scheduledAt = parseNewYorkInput(scheduledLocal);
        if (scheduledAt < Date.now() + 120_000) throw new Error("Programa el envío con al menos dos minutos de antelación.");
      } catch (reason) { setError(errorMessage(reason)); return; }
    }
    working.current = true; setBusy(true); setError("");
    try {
      const result = await request<{ campaign: EmailCampaign }>(`/api/admin/email/campaigns/${review.id}`, { body: { action: sendMode === "now" ? "start" : "schedule", expectedVersion: review.version, ...(scheduledAt ? { scheduledAt } : {}) } });
      setReview(null); setDraft(null); setSaved(""); setSelected(result.campaign.id); setDetail(null); setDetailCursors([null]); setDetailRevision(value => value + 1);
      setNotice(sendMode === "now" ? "Campaña confirmada. El servidor preparará y enviará los lotes." : "Campaña programada. Puedes pausarla o cancelarla desde su detalle."); onChanged();
    } catch (reason) { setError(errorMessage(reason)); }
    finally { working.current = false; setBusy(false); }
  }

  async function checkReviewState() {
    if (!review || working.current) return;
    setReviewLoading(true); setError("");
    try {
      const result = await request<CampaignDetailResponse>(`/api/admin/email/campaigns/${review.id}`);
      if (result.campaign.status !== "draft") { setSelected(result.campaign.id); setDetail(result); setReview(null); setDraft(null); setSaved(""); onChanged(); }
      else { setReview(result.campaign); setConfirmed(false); }
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setReviewLoading(false); }
  }

  async function action(value: "pause" | "resume" | "cancel" | "process" | "refresh"): Promise<boolean> {
    if (!detail || working.current) return false;
    working.current = true; setBusy(true); setError("");
    try {
      const result = await request<{ campaign: EmailCampaign }>(`/api/admin/email/campaigns/${detail.campaign.id}`, { body: { action: value, expectedVersion: detail.campaign.version } });
      setDetail(previous => previous ? { ...previous, campaign: result.campaign, stats: result.campaign.stats } : previous);
      setDetailRevision(revision => revision + 1); onChanged(); return true;
    } catch (reason) { setError(errorMessage(reason)); return false; }
    finally { working.current = false; setBusy(false); }
  }

  const campaigns = [...new Map([...more, ...(response?.campaigns ?? [])].map(campaign => [campaign.id, campaign])).values()].sort((a, b) => b.updatedAt - a.updatedAt);
  const shown = campaigns.filter(campaign => filter === "all" || (filter === "active" ? ["scheduled", "preparing", "sending", "paused", "attention"].includes(campaign.status) : filter === campaign.status));
  const audience = reviewAudience && review ? review.audience === "all" ? reviewAudience.counts.active : reviewAudience.activeByLocale[review.audience] : null;
  return <div className={styles.stack}>
    {notice && <p role="status" className={styles.success}>{notice}</p>}
    {selected ? detail?.campaign.id === selected ? <CampaignDetail data={detail} loading={detailLoading} error={error} busy={busy} page={detailCursors.length} onBack={() => { setSelected(null); setDetail(null); setError(""); onCloseCampaign?.(); }} onAction={action} onEdit={() => editCampaign(detail.campaign)} onReview={() => void openReview(detail.campaign)} onPrevious={() => setDetailCursors(previous => previous.slice(0, -1))} onNext={() => detail.nextCursor && setDetailCursors(previous => [...previous, detail.nextCursor])} /> : <><button className={styles.textButton} onClick={() => { setSelected(null); setError(""); onCloseCampaign?.(); }}>← Todas las campañas</button>{error ? <p className={styles.error} role="alert">{error}</p> : <p className={styles.loading} role="status">Cargando campaña…</p>}</> : <>
      <header className={styles.sectionHead}><div><h3>Una campaña, cada idioma</h3><p>Guarda el borrador, revisa la lista y confirma cuándo enviarlo.</p></div>{draft && !editorOpen && <button className={styles.button} onClick={() => setEditorOpen(true)}>Continuar borrador</button>}</header>
      <div className={styles.filters}><label className={styles.field}>Ver campañas<select value={filter} onChange={event => setFilter(event.target.value)}><option value="all">Todas</option><option value="draft">Borradores</option><option value="active">En curso o pendientes</option><option value="completed">Procesadas</option><option value="cancelled">Canceladas</option></select></label><p className={styles.hint}>Se muestran las campañas cargadas, de la más reciente a la más antigua.</p></div>
      {error && !editorOpen && !review && <p className={styles.error} role="alert">{error}</p>}
      {!response ? <p className={styles.loading} role="status">Las campañas aparecerán cuando se cargue el servicio.</p> : shown.length ? <ul className={styles.records}>{shown.map(campaign => <li className={styles.record} key={campaign.id}><div><h4>{campaign.name}</h4><div className={styles.recordMeta}><span className={styles.badge} data-tone={statusTone(campaign.status)}>{CAMPAIGN_STATUS_LABELS[campaign.status]}</span><small>{audienceLabel(campaign.audience)}</small></div><p>{campaign.status === "draft" ? "Sin enviar" : `${campaign.stats.sent} aceptados · ${campaign.stats.delivered} entregas confirmadas`}{campaign.scheduledAt ? ` · Desde ${emailDate(campaign.scheduledAt)}` : ` · ${emailDate(campaign.updatedAt)}`}</p></div><div className={styles.actions}>{campaign.status === "draft" && <button className={`${styles.button} ${styles.smallButton}`} onClick={() => editCampaign(campaign)}>Editar</button>}<button className={`${styles.button} ${styles.smallButton}`} onClick={() => { setSelected(campaign.id); setDetailCursors([null]); setDetail(null); setError(""); }}>Ver campaña</button></div></li>)}</ul>
        : <div className={styles.empty}><Icon name="mail" size={30} /><h3>{campaigns.length ? "No hay campañas con este filtro" : "Tu próxima novedad empieza aquí"}</h3><p>Crea una campaña en español e inglés. No se envía nada hasta que revises el contenido y lo confirmes.</p></div>}
      {(moreLoaded ? moreCursor : response?.nextCursor) && <div className={styles.pagination}><button className={styles.button} disabled={moreBusy} onClick={() => void loadMore()}>{moreBusy ? "Cargando…" : "Cargar más campañas"}</button></div>}
    </>}
    <CampaignEditor draft={draft} open={editorOpen} busy={busy} dirty={dirty} error={error} request={request} onChange={value => { if (!working.current) { setDraft(value); setError(""); setNotice(""); } }} onClose={() => { if (!working.current) setEditorOpen(false); }} onSave={() => void saveDraft()} onReview={() => void reviewDraft()} />
    <Sheet open={!!review} onClose={() => { if (!working.current) setReview(null); }} title="Última revisión antes de enviar" subtitle="Nada se envía hasta que confirmes aquí." maxWidth={610} footer={<div className={`${styles.workspace} ${styles.editorFooter}`}><div className={styles.actions}><button className={styles.button} disabled={busy} onClick={() => { setReview(null); if (draft) setEditorOpen(true); }}>Volver</button><button className={styles.primary} disabled={busy || reviewLoading || !confirmed || audience === null || audience === 0 || !reviewAudience?.countsComplete || !health?.providerConfigured || (sendMode === "scheduled" && !health?.cronConfigured)} onClick={() => void sendCampaign()}>{busy ? "Confirmando…" : sendMode === "scheduled" ? "Confirmar programación" : "Confirmar y enviar"}</button></div></div>}>
      {review && <div className={`${styles.workspace} ${styles.review}`}><dl><dt>Campaña</dt><dd><strong>{review.name}</strong></dd><dt>Idiomas</dt><dd>{audienceLabel(review.audience)}</dd><dt>Audiencia actual</dt><dd>{reviewLoading ? "Comprobando…" : audience === null ? "No disponible" : `${reviewAudience?.countsComplete ? "" : "Al menos "}${audience} ${audience === 1 ? "suscriptor activo" : "suscriptores activos"}`}</dd>{(review.audience === "all" ? ["es", "en"] as const : [review.audience]).map(locale => <div key={locale} style={{ display: "contents" }}><dt>Asunto {locale.toUpperCase()}</dt><dd>{review.content[locale].subject}</dd></div>)}</dl>
        <p className={styles.notice}>La audiencia puede cambiar. Se vuelve a comprobar la suscripción antes de cada envío; las bajas y las direcciones bloqueadas se excluyen.</p>
        {!health?.providerConfigured && <p className={styles.error}>El servicio de correo todavía no está configurado para enviar.</p>}
        {reviewAudience && !reviewAudience.countsComplete && <p className={styles.warning}>El recuento de destinatarios está incompleto. Revisa la lista antes de confirmar; el envío está bloqueado hasta disponer del recuento completo.</p>}
        {audience === 0 && <p className={styles.warning}>No hay suscriptores activos para esta selección.</p>}
        <label className={styles.field}>Cuándo enviar<select value={sendMode} disabled={busy} onChange={event => { setSendMode(event.target.value as "now" | "scheduled"); setConfirmed(false); }}><option value="now">Al confirmar</option><option value="scheduled" disabled={!health?.cronConfigured}>Programar para más adelante</option></select></label>
        {sendMode === "scheduled" && <label className={styles.field}>Fecha y hora de Nueva York<input type="datetime-local" value={scheduledLocal} disabled={busy} onChange={event => { setScheduledLocal(event.target.value); setConfirmed(false); }} /><small>El envío comenzará a partir de esta hora. El sistema revisa los pendientes aproximadamente cada {health?.scheduleIntervalMinutes ?? 5} minutos.</small></label>}
        <label className={styles.checkbox}><input type="checkbox" checked={confirmed} disabled={busy || reviewLoading} onChange={event => setConfirmed(event.target.checked)} /><span>He revisado {review.audience === "all" ? "ambos idiomas" : "el contenido"} y autorizo {sendMode === "scheduled" ? "programar" : "enviar"} esta campaña a los suscriptores seleccionados.</span></label>
        {error && <><p className={styles.error} role="alert">{error}</p><button className={styles.button} disabled={busy || reviewLoading} onClick={() => void checkReviewState()}>Comprobar estado de la campaña</button></>}
      </div>}
    </Sheet>
  </div>;
}
