'use client';
import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import type { MemberGroup } from '@/lib/members';
import { couponDateBoundary } from '@/lib/coupon';
interface Application { id: string; name: string; club: string; memberCode: string; email: string; revision: number }
export default function SocioApplications({ groups, onChange, expanded = false }: { groups: MemberGroup[]; onChange: () => Promise<void>; expanded?: boolean }) {
  const [open, setOpen] = useState(false);
  if (expanded) return <section><p>Enlace para compartir: <a href="/socio" target="_blank" rel="noreferrer">notacroissant.com/socio</a></p><Applications groups={groups} onChange={onChange} /></section>;
  return <details onToggle={e => setOpen(e.currentTarget.open)}><summary>Solicitudes con carnet SOCIO</summary><p>Enlace para compartir: <a href="/socio" target="_blank" rel="noreferrer">notacroissant.com/socio</a>. El cliente sube su carnet, revisa los datos y verifica su correo.</p>{open && <Applications groups={groups} onChange={onChange} />}</details>;
}
function Applications({ groups, onChange }: { groups: MemberGroup[]; onChange: () => Promise<void> }) {
  const { getToken } = useAuth();
  const [rows, setRows] = useState<Application[]>([]), [cursor, setCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<Application | null>(null), [image, setImage] = useState('');
  const [groupId, setGroupId] = useState(''), [memberCode, setMemberCode] = useState(''), [expiry, setExpiry] = useState(''), [confirmed, setConfirmed] = useState(false), [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  async function api(query = '', body?: Record<string, unknown>) {
    const res = await fetch(`/api/admin/member-applications${query}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${await getToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await res.json(); if (!res.ok) throw new Error(data.error); return data;
  }
  async function load(after?: string) { const data = await api(after ? `?cursor=${after}` : ''); setRows(old => after ? [...old, ...data.applications] : data.applications); setCursor(data.nextCursor); }
  useEffect(() => { void load().catch(e => setError(e.message)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  async function run(fn: () => Promise<void>) { setBusy(true); setError(''); setNotice(''); try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo completar.'); } finally { setBusy(false); } }
  async function review(action: 'approve' | 'reject') {
    if (!selected) return;
    await run(async () => {
      await api('', { action, id: selected.id, revision: selected.revision, groupId, memberCode, expiresAt: couponDateBoundary(expiry, true), confirmed, note });
      setSelected(null); setRejecting(false); setImage(''); setNotice(action === 'approve' ? 'Membresía activada. La imagen se eliminó; los datos quedan vinculados a su cuenta y grupo.' : 'Solicitud rechazada. El cliente verá el motivo en SOCIO y podrá enviar un nuevo carnet. La imagen se eliminó.');
      await load(); await onChange();
    });
  }
  return <div style={{ display: 'grid', gap: 14, marginTop: 14 }}>
    <p>La lectura automática solo rellena campos. Comprueba la identidad y vigencia con SOCIO antes de aprobar. No se activa ningún cupón por subir una foto.</p>
    <button className="btn" disabled={busy} onClick={() => void run(() => load())}>Actualizar solicitudes</button>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {!rows.length && <p>No hay solicitudes pendientes.</p>}
    {rows.map(m => <article key={m.id} style={{ borderTop: '1px solid var(--line-strong)', paddingTop: 12, overflowWrap: 'anywhere' }}><strong>{m.name}</strong><p>{m.email}<br />{m.club} · {m.memberCode}</p><button className="btn" disabled={busy} onClick={() => void run(async () => { setSelected(m); setRejecting(false); setImage(''); setGroupId(''); setMemberCode(m.memberCode); setConfirmed(false); setNote(''); setExpiry(''); const data = await api(`?image=${m.id}`); setImage(data.image); })}>Revisar carnet</button></article>)}
    {cursor && <button className="btn" disabled={busy} onClick={() => void run(() => load(cursor))}>Cargar más solicitudes</button>}
    {selected && <section className="card" aria-label="Revisión de carnet" style={{ padding: 16, display: 'grid', gap: 12 }}>
      <h3>{selected.name} · {selected.email}</h3>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn" style={{ color: '#a12622', borderColor: '#a12622' }} disabled={busy} aria-expanded={rejecting} aria-controls="socio-rejection" onClick={() => setRejecting(true)}>Rechazar solicitud</button>
        <button className="btn" disabled={busy} onClick={() => { setSelected(null); setRejecting(false); setImage(''); }}>Cerrar revisión</button>
      </div>
      {rejecting && <section id="socio-rejection" aria-label="Rechazar solicitud" style={{ padding: 16, border: '1px solid #a12622', borderRadius: 12, display: 'grid', gap: 12 }}>
        <label>Motivo del rechazo (obligatorio)<textarea autoFocus className="field" maxLength={300} value={note} onChange={e => setNote(e.target.value)} disabled={busy} aria-describedby="socio-rejection-help" placeholder="Por ejemplo: el carnet no es legible o la membresía no está vigente." /></label>
        <p id="socio-rejection-help" style={{ margin: 0, fontSize: 13 }}>El cliente verá este motivo al entrar en SOCIO y podrá presentar un nuevo carnet. No se activará la membresía y se eliminará la imagen enviada.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" style={{ background: '#a12622', color: '#fff', borderColor: '#a12622' }} disabled={busy || !note.trim()} onClick={() => void review('reject')}>{busy ? 'Guardando…' : 'Confirmar rechazo'}</button>
          <button className="btn" disabled={busy} onClick={() => setRejecting(false)}>Volver a la revisión</button>
        </div>
      </section>}
      {image && <img src={image} alt={`Carnet enviado por ${selected.name}`} style={{ width: '100%', maxHeight: 500, objectFit: 'contain' }} />}
      <p>Club indicado: {selected.club}. Selecciona abajo el grupo real del club para mantener las cuentas separadas.</p>
      <label>Grupo verificado<select className="field" value={groupId} onChange={e => setGroupId(e.target.value)} disabled={busy}><option value="">Selecciona el equipo de SOCIO</option>{groups.filter(g => g.partner.trim().toUpperCase() === 'SOCIO').map(g => <option value={g.id} key={g.id}>{g.partner} · {g.team || 'General'}</option>)}</select></label>
      <p style={{ fontSize: 12 }}>Si falta el equipo, créalo en «Crear un grupo de socios» con partner SOCIO.</p>
      <label>SOCIO ID verificado<input className="field" value={memberCode} maxLength={40} onChange={e => setMemberCode(e.target.value)} disabled={busy} /></label>
      <label>Válida hasta (opcional)<input className="field" type="date" value={expiry} onChange={e => setExpiry(e.target.value)} disabled={busy} /></label>
      <p style={{ fontSize: 12 }}>No deduzcas el vencimiento de una fecha sin etiqueta del carnet. Vacío = hasta suspender la membresía.</p>
      <label style={{ display: 'flex', alignItems: 'start', gap: 8 }}><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />Verifiqué con SOCIO que esta persona es titular de este ID y tiene membresía vigente.</label>
      <button className="btn btn-primary" disabled={busy || rejecting || !image || !groupId || !confirmed} onClick={() => void review('approve')}>Aprobar y vincular a su cuenta</button>
    </section>}
  </div>;
}
