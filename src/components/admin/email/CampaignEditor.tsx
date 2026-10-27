"use client";

import { useState } from "react";
import Sheet from "@/components/ui/Sheet";
import { type CampaignAudience, type CampaignContent, type CampaignLocale } from "@/lib/emailCampaign";
import { errorMessage, type EmailRequest } from "./emailClient";
import styles from "./EmailWorkspace.module.css";

export interface CampaignDraft {
  id: string;
  name: string;
  audience: CampaignAudience;
  content: Record<CampaignLocale, CampaignContent>;
  expectedVersion?: number;
}

export default function CampaignEditor({ draft, open, busy, dirty, error, request, onChange, onClose, onSave, onReview }: {
  draft: CampaignDraft | null; open: boolean; busy: boolean; dirty: boolean; error: string; request: EmailRequest;
  onChange: (value: CampaignDraft) => void; onClose: () => void; onSave: () => void; onReview: () => void;
}) {
  const [locale, setLocale] = useState<CampaignLocale>("es");
  const [preview, setPreview] = useState<{ html: string; subject: string } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false), [previewError, setPreviewError] = useState("");
  const blocked = busy || previewBusy;
  async function viewPreview() {
    if (!draft || blocked) return;
    setPreviewError(""); setPreviewBusy(true);
    try { setPreview(await request<{ html: string; subject: string }>("/api/admin/email/preview", { body: { content: draft.content, locale } })); }
    catch (reason) { setPreviewError(errorMessage(reason)); }
    finally { setPreviewBusy(false); }
  }
  function changeContent(key: keyof CampaignContent, value: string) {
    if (!draft) return;
    onChange({ ...draft, content: { ...draft.content, [locale]: { ...draft.content[locale], [key]: value } } });
    setPreview(null); setPreviewError("");
  }
  const copy = draft?.content[locale];
  return <Sheet open={open && !!draft} onClose={() => { if (!blocked) { setPreview(null); onClose(); } }} title={preview ? "Así se verá el correo" : "Prepara tu campaña"} subtitle={preview ? (locale === "es" ? "Vista previa en español" : "English preview") : "Guarda primero; el envío se confirma en un paso separado."} maxWidth={740}
    footer={<div className={`${styles.workspace} ${styles.editorFooter}`}>
      {preview ? <button className={styles.button} onClick={() => setPreview(null)}>Volver a editar</button> : <>
        <div className={styles.actions}>
          <button className={styles.button} disabled={blocked || !copy?.subject.trim() || !copy?.message.trim()} onClick={() => void viewPreview()}>{previewBusy ? "Preparando vista…" : "Vista previa"}</button>
          <button className={styles.button} disabled={blocked || !draft?.name.trim()} onClick={onSave}>{busy ? "Guardando…" : "Guardar borrador"}</button>
          <button className={styles.primary} disabled={blocked || !draft?.name.trim()} onClick={onReview}>Revisar envío</button>
        </div>
        <small>{dirty ? "Tienes cambios sin guardar. Al cerrar se conservan mientras sigas en Email." : "Borrador guardado. Puedes volver y continuar después."}</small>
      </>}
    </div>}>
    <div className={`${styles.workspace} ${styles.form}`}>
      {(error || previewError) && <p className={styles.error} role="alert">{previewError || error}</p>}
      {preview ? <><div><span className={styles.eyebrow}>Asunto</span><h3 style={{ marginTop: 7 }}>{preview.subject}</h3></div><iframe className={styles.preview} title={`Vista previa ${locale === "es" ? "en español" : "en inglés"}`} sandbox="" referrerPolicy="no-referrer" srcDoc={preview.html} /><p className={styles.hint}>Esta vista previa no envía ningún correo. Los enlaces están desactivados aquí.</p></> : draft && copy && <>
        <div className={styles.formGrid}>
          <label className={styles.field}>Nombre interno<input value={draft.name} maxLength={64} disabled={blocked} placeholder="Horneada del fin de semana" onChange={event => onChange({ ...draft, name: event.target.value })} /><small>Solo lo ve tu equipo; no es el asunto del correo.</small></label>
          <label className={styles.field}>Destinatarios<select value={draft.audience} disabled={blocked} onChange={event => onChange({ ...draft, audience: event.target.value as CampaignAudience })}><option value="all">Todos los suscriptores activos</option><option value="es">Solo español</option><option value="en">Solo inglés</option></select><small>Se excluyen bajas, direcciones bloqueadas y altas sin confirmar.</small></label>
        </div>
        <div><div className={styles.languages} aria-label="Idioma del contenido"><button aria-pressed={locale === "es"} disabled={blocked} onClick={() => { setLocale("es"); setPreviewError(""); }}>Español</button><button aria-pressed={locale === "en"} disabled={blocked} onClick={() => { setLocale("en"); setPreviewError(""); }}>English</button></div><p className={styles.hint} style={{ marginTop: 9 }}>{draft.audience === "all" ? "Completa ambos idiomas. Cada suscriptor recibirá su versión." : draft.audience === locale ? "Este es el idioma que recibirán los destinatarios seleccionados." : "Esta versión se conserva, pero no se enviará a la audiencia seleccionada."}</p></div>
        <label className={styles.field}>{locale === "es" ? "Asunto · español" : "Subject · English"}<input value={copy.subject} maxLength={140} disabled={blocked} placeholder={locale === "es" ? "Tu próxima caja de medialunas" : "Your next box of medialunas"} onChange={event => changeContent("subject", event.target.value)} /><small>{copy.subject.length}/140 caracteres</small></label>
        <label className={styles.field}>{locale === "es" ? "Mensaje · español" : "Message · English"}<textarea value={copy.message} rows={9} maxLength={12000} disabled={blocked} placeholder={locale === "es" ? "Cuenta la novedad y por qué les va a gustar…" : "Share what is new and why they will love it…"} onChange={event => changeContent("message", event.target.value)} /><small>Texto sencillo con saltos de línea. La firma de NOT y el enlace de baja se añaden automáticamente.</small></label>
        <div className={styles.formGrid}>
          <label className={styles.field}>{locale === "es" ? "Texto del botón" : "Button text"}<input value={copy.ctaLabel} disabled={blocked} maxLength={60} onChange={event => changeContent("ctaLabel", event.target.value)} /></label>
          <label className={styles.field}>{locale === "es" ? "Enlace del botón" : "Button link"}<input type="url" value={copy.ctaUrl} disabled={blocked} maxLength={1000} onChange={event => changeContent("ctaUrl", event.target.value)} /></label>
        </div><p className={styles.hint}>Usa un enlace público de la web de NOT o de Instagram. Para omitir el botón, deja vacíos ambos campos.</p>
      </>}
    </div>
  </Sheet>;
}
