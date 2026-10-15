"use client";
import { AUTO_BADGE_IDS, BUILTIN_BADGES } from "@/lib/badges";
import { normalizeWhatsappPhone } from "@/lib/whatsappWorkspace";
import styles from "./whatsappInbox.module.css";

export type CustomerEditValues = { name: string; phone: string; email: string; note: string; badges: string[] };
export type CustomerEditDraft = { original: CustomerEditValues; values: CustomerEditValues };

/** The inbox owns the draft, so closing this panel does not discard edits. */
export default function WhatsAppCustomerEditor({ draft, saving, error, onChange, onSave, onCancel }: {
  draft: CustomerEditDraft; saving: boolean; error: string; onChange: (draft: CustomerEditDraft) => void;
  onSave: (patch: Partial<CustomerEditValues>) => Promise<void>; onCancel: () => void;
}) {
  const values = draft.values;
  const update = (patch: Partial<CustomerEditValues>) => onChange({ ...draft, values: { ...values, ...patch } });
  const phoneValid = !values.phone.trim() || !!normalizeWhatsappPhone(values.phone);
  const tags = [...BUILTIN_BADGES.filter(b => !AUTO_BADGE_IDS.has(b.id)), ...values.badges.filter(id => !BUILTIN_BADGES.some(b => b.id === id)).map(id => ({ id, label: id.replace(/-/g, " ") }))];
  return <form onSubmit={e => {
    e.preventDefault();
    if (saving || !phoneValid || !values.name.trim()) return;
    const patch: Partial<CustomerEditValues> = {};
    for (const key of ["name", "phone", "email", "note"] as const) if (values[key].trim() !== draft.original[key].trim()) patch[key] = values[key].trim();
    if (JSON.stringify(values.badges) !== JSON.stringify(draft.original.badges)) patch.badges = values.badges;
    if (Object.keys(patch).length) void onSave(patch); else onCancel();
  }}>
    <fieldset disabled={saving} className={styles.customerEdit}>
      <legend>Editar ficha del cliente</legend>
      <label>Nombre<input required maxLength={120} autoComplete="off" value={values.name} onChange={e => update({ name: e.target.value })} /></label>
      <label>Teléfono guardado<input type="tel" maxLength={40} autoComplete="off" value={values.phone} onChange={e => update({ phone: e.target.value })} aria-invalid={!phoneValid} /></label>
      {!phoneValid && <p role="alert" className={styles.hint}>Escribe el teléfono con su prefijo internacional, por ejemplo +1.</p>}
      <label>Email<input type="email" maxLength={200} autoComplete="off" value={values.email} onChange={e => update({ email: e.target.value })} /></label>
      <small>Si dejas el teléfono o el email vacío, se recupera el dato original del cliente o del pedido.</small>
      <label>Nota interna<textarea rows={4} maxLength={500} value={values.note} onChange={e => update({ note: e.target.value })} placeholder="Preferencias y detalles para el equipo" /></label>
      <small>{values.note.length}/500 · Solo visible para el equipo</small>
      <div className={styles.customerEditTags} role="group" aria-label="Etiquetas del cliente">{tags.map(tag => <button key={tag.id} type="button" disabled={!values.badges.includes(tag.id) && values.badges.length >= 20} aria-pressed={values.badges.includes(tag.id)} onClick={() => update({ badges: values.badges.includes(tag.id) ? values.badges.filter(id => id !== tag.id) : [...values.badges, tag.id] })}>{tag.label}</button>)}</div>
      <p className={styles.hint}>Se actualiza la ficha compartida del equipo. El número de esta conversación, el acceso del cliente y los pedidos ya creados conservan sus datos.</p>
      {error && <p role="alert" className={styles.panelError}>{error}</p>}
      <div className={styles.customerEditActions}><button type="submit" className={styles.primaryButton} disabled={!phoneValid || !values.name.trim()}>{saving ? "Guardando…" : "Guardar ficha"}</button><button type="button" className={styles.textButton} onClick={onCancel}>Descartar cambios</button></div>
      <small>Puedes cerrar el panel y continuar después: el borrador se conserva mientras sigas en WhatsApp.</small>
    </fieldset>
  </form>;
}
