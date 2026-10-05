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
      setSelected(null); setImage(''); setNotice(action === 'approve' ? 'Membresía activada. La imagen se eliminó; los datos quedan vinculados a su cuenta y grupo.' : 'Solicitud devuelta para corregir. La imagen se eliminó.');
      await load(); await onChange();
    });
  }
  return <div style={{ display: 'grid', gap: 14, marginTop: 14 }}>
    <p>La lectura automática solo rellena campos. Comprueba la identidad y vigencia con SOCIO antes de aprobar. No se activa ningún cupón por subir una foto.</p>
    <button className="btn" disabled={busy} onClick={() => void run(() => load())}>Actualizar solicitudes</button>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {!rows.length && <p>No hay solicitudes pendientes.</p>}
    {rows.map(m => <article key={m.id} style={{ borderTop: '1px solid var(--line-strong)', paddingTop: 12, overflowWrap: 'anywhere' }}><strong>{m.name}</strong><p>{m.email}<br />{m.club} · {m.memberCode}</p><button className="btn" disabled={busy} onClick={() => void run(async () => { setSelected(m); setImage(''); setGroupId(''); setMemberCode(m.memberCode); setConfirmed(false); setNote(''); setExpiry(''); const data = await api(`?image=${m.id}`); setImage(data.image); })}>Revisar carnet</button></article>)}
    {cursor && <button className="btn" disabled={busy} onClick={() => void run(() => load(cursor))}>Cargar más solicitudes</button>}
    {selected && <section className="card" aria-label="Revisión de carnet" style={{ padding: 16, display: 'grid', gap: 12 }}>
      <h3>{selected.name} · {selected.email}</h3>
      {image && <img src={image} alt={`Carnet enviado por ${selected.name}`} style={{ width: '100%', maxHeight: 500, objectFit: 'contain' }} />}
      <p>Club indicado: {selected.club}. Selecciona abajo el grupo real del club para mantener las cuentas separadas.</p>
      <label>Grupo verificado<select className="field" value={groupId} onChange={e => setGroupId(e.target.value)} disabled={busy}><option value="">Selecciona el equipo de SOCIO</option>{groups.filter(g => g.partner.trim().toUpperCase() === 'SOCIO').map(g => <option value={g.id} key={g.id}>{g.partner} · {g.team || 'General'}</option>)}</select></label>
      <p style={{ fontSize: 12 }}>Si falta el equipo, créalo en «Crear un grupo de socios» con partner SOCIO.</p>
      <label>SOCIO ID verificado<input className="field" value={memberCode} maxLength={40} onChange={e => setMemberCode(e.target.value)} disabled={busy} /></label>
      <label>Válida hasta (opcional)<input className="field" type="date" value={expiry} onChange={e => setExpiry(e.target.value)} disabled={busy} /></label>
      <p style={{ fontSize: 12 }}>No deduzcas el vencimiento de una fecha sin etiqueta del carnet. Vacío = hasta suspender la membresía.</p>
      <label style={{ display: 'flex', alignItems: 'start', gap: 8 }}><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />Verifiqué con SOCIO que esta persona es titular de este ID y tiene membresía vigente.</label>
      <button className="btn btn-primary" disabled={busy || !image || !groupId || !confirmed} onClick={() => void review('approve')}>Aprobar y vincular a su cuenta</button>
      <label>Si debe corregir algo, indica el motivo<textarea className="field" maxLength={300} value={note} onChange={e => setNote(e.target.value)} disabled={busy} /></label>
      <button className="btn" disabled={busy || !note.trim()} onClick={() => void review('reject')}>Devolver para corregir</button>
      <button className="btn" disabled={busy} onClick={() => { setSelected(null); setImage(''); }}>Cerrar revisión</button>
    </section>}
  </div>;
}
