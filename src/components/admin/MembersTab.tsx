'use client';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { couponDate, couponDateBoundary } from '@/lib/coupon';
import { parseMemberEmails, type MemberGroup, type MemberRow } from '@/lib/members';
import WorkTabs from './WorkTabs';
import SocioApplications from './SocioApplications';
const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 };
const label = { display: 'grid', gap: 6 };
const delivery: Record<string, string> = { queued: 'En cola', sending: 'Procesando', sent: 'Enviada al proveedor', delivered: 'Entregada', failed: 'Error de envío', unknown: 'Envío por comprobar', disabled: 'Desactivado' };
const sendable = (m: MemberRow) => m.status === 'pending' && (!m.expiresAt || m.expiresAt > Date.now()) && (!['sent', 'delivered', 'sending'].includes(m.deliveryStatus || '') || (m.inviteExpiresAt || 0) <= Date.now());
export default function MembersTab({ onGroupsChange }: { onGroupsChange?: (groups: MemberGroup[]) => void }) {
  const { getToken } = useAuth();
  const [groups, setGroups] = useState<MemberGroup[]>([]), [groupId, setGroupId] = useState('');
  const [members, setMembers] = useState<MemberRow[]>([]), [cursor, setCursor] = useState<string | null>(null);
  const [partner, setPartner] = useState(''), [team, setTeam] = useState(''), [emails, setEmails] = useState(''), [end, setEnd] = useState('');
  const [locale, setLocale] = useState('es'), [search, setSearch] = useState(''), [filter, setFilter] = useState('Todos');
  const [selected, setSelected] = useState<string[]>([]), [review, setReview] = useState<string[]>([]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [progress, setProgress] = useState(''), [expiryId, setExpiryId] = useState(''), [expiry, setExpiry] = useState('');
  const stop = useRef(false), generation = useRef(0);
  useEffect(() => () => { stop.current = true; generation.current++; }, []);
  async function api(body?: Record<string, unknown>, query = '') {
    const token = await getToken();
    const res = await fetch(`/api/admin/members${query}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await res.json(); if (!res.ok) throw new Error(data.error || 'No se pudo completar la operación.'); return data;
  }
  async function load(id = groupId, after?: string) {
    const current = ++generation.current;
    const data = await api(undefined, id ? `?groupId=${id}${after ? `&cursor=${after}` : ''}` : '');
    if (current !== generation.current) return;
    setGroups(data.groups); onGroupsChange?.(data.groups);
    setMembers(rows => after ? [...rows, ...data.members] : data.members); setCursor(data.nextCursor);
  }
  useEffect(() => { setSelected([]); setReview([]); setMembers([]); setCursor(null); void load(groupId).catch(e => setError(e.message)); }, [groupId]); // eslint-disable-line react-hooks/exhaustive-deps
  async function run(fn: () => Promise<void>) { setBusy(true); setError(''); setNotice(''); try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo completar.'); } finally { setBusy(false); } }
  const parsed = parseMemberEmails(emails), visible = members.filter(m => m.email.includes(search.toLowerCase()) && (filter === 'Todos' || m.status === filter));
  const chosen = groups.find(g => g.id === groupId);
  async function send() {
    const ids = [...review]; setReview([]); stop.current = false;
    await run(async () => {
      let sent = 0, failed = 0, processed = 0;
      for (const id of ids) {
        if (stop.current) break;
        setProgress(`Procesando ${processed + 1} de ${ids.length}…`);
        try { const r = await api({ action: 'send', id, locale }); if (['sent', 'delivered'].includes(r.status)) sent++; else failed++; }
        catch { failed++; }
        processed++;
        if (processed < ids.length && !stop.current) await new Promise(resolve => setTimeout(resolve, 600));
      }
      setProgress(''); setSelected([]);
      setNotice(`${sent} aceptadas por el proveedor · ${failed} pendientes de revisar · ${ids.length - processed} sin procesar. Puedes consultar los estados y reintentar los fallos.`);
      await load();
    });
  }
  return <section className="card" aria-label="Socios y equipos" style={{ padding: 20, display: 'grid', gap: 16 }}>
    <header><h2 style={{ margin: 0 }}>Socios y equipos</h2><p>Añade solo miembros autorizados por el partner. Cada persona deberá tener una cuenta con el correo invitado y verificarlo para activar su membresía.</p></header>
    {error && <p role="alert" style={{ color: 'var(--terracotta)' }}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <WorkTabs disabled={busy} label="Gestión de socios" items={[
      { key: "miembros", label: "Miembros", content: <>
    <label style={label}>Partner / equipo<select className="field" disabled={busy} value={groupId} onChange={e => setGroupId(e.target.value)}><option value="">Selecciona un grupo</option>{groups.map(g => <option key={g.id} value={g.id}>{g.partner} · {g.team || 'General'}</option>)}</select></label>
        {groupId ? <>

      <div style={grid}><label style={label}>Buscar correo<input className="field" value={search} onChange={e => setSearch(e.target.value)} /></label><label style={label}>Estado<select className="field" value={filter} onChange={e => setFilter(e.target.value)}><option>Todos</option><option value="pending">Pendientes de activar</option><option value="active">Activados</option><option value="suspended">Suspendidos</option></select></label><label style={label}>Idioma de las invitaciones<select className="field" disabled={busy || !!review.length} value={locale} onChange={e => setLocale(e.target.value)}><option value="es">Español</option><option value="en">English</option></select></label></div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button className="btn" disabled={busy} onClick={() => setSelected(visible.filter(sendable).map(m => m.id))}>Seleccionar pendientes visibles</button><button className="btn" disabled={busy || !selected.length} onClick={() => setReview([...selected])}>Revisar invitaciones ({selected.length})</button><button className="btn" disabled={busy} onClick={() => void run(() => load())}>Actualizar estados</button></div>
      <p style={{ fontSize: 12, margin: 0 }}>Las invitaciones vencen en 7 días. Reintentar un envío pendiente conserva el mismo correo para evitar duplicados. Una invitación ya enviada podrá renovarse cuando venza.</p>
      {!!review.length && <div className="card" style={{ padding: 16 }} role="region" aria-label="Revisar envío"><h3>Enviar {review.length} invitaciones</h3><p>{chosen?.partner} · {chosen?.team || 'General'} · {locale === 'en' ? 'English' : 'Español'}</p><p>Cada correo incluirá un enlace personal para crear o iniciar sesión, verificar el correo y activar la membresía. No incluye una promesa de descuento ni suscribe a publicidad.</p><ul style={{ maxHeight: 180, overflow: 'auto' }}>{members.filter(m => review.includes(m.id)).map(m => <li key={m.id}>{m.email}</li>)}</ul><button className="btn btn-terracotta" disabled={busy} onClick={() => void send()}>Enviar {review.length === 1 ? 'invitación' : 'invitaciones'}</button> <button className="btn" disabled={busy} onClick={() => setReview([])}>Cancelar</button></div>}
      {progress && <div role="status">{progress} <button className="btn" onClick={() => { stop.current = true; }}>Detener después de este correo</button><p>Mantén esta pestaña abierta mientras se procesa el lote.</p></div>}
      {!members.length && <p>No hay socios en este grupo todavía.</p>}
      {visible.map(m => <article key={m.id} style={{ borderTop: '1px solid var(--line-strong)', paddingTop: 14, display: 'grid', gap: 8 }}>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', overflowWrap: 'anywhere' }}><input type="checkbox" aria-label={`Seleccionar ${m.email}`} disabled={busy || !sendable(m)} checked={selected.includes(m.id)} onChange={e => setSelected(ids => e.target.checked ? [...ids, m.id] : ids.filter(id => id !== m.id))} /><strong>{m.email}</strong></label>
        {m.memberCode && <div>SOCIO ID: <strong>{m.memberCode}</strong></div>}
        <div>{m.status === 'active' ? 'Cuenta activada' : m.status === 'suspended' ? 'Suspendido' : 'Pendiente de activar'} · {m.expiresAt && m.expiresAt <= Date.now() ? 'Membresía vencida' : m.expiresAt ? `Vigente hasta ${couponDate(m.expiresAt)}` : 'Sin vencimiento'}</div>
        <div style={{ fontSize: 13 }}>{m.deliveryStatus ? delivery[m.deliveryStatus] || m.deliveryStatus : 'Sin invitación'}{m.inviteExpiresAt ? ` · Enlace hasta ${couponDate(m.inviteExpiresAt)}` : ''}{m.deliveryError ? ` · ${m.deliveryError}` : ''}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}><button className="btn" disabled={busy || !sendable(m)} onClick={() => setReview([m.id])}>Invitar individualmente</button><button className="btn" disabled={busy} onClick={() => { setExpiryId(m.id); setExpiry(couponDate(m.expiresAt)); }}>Cambiar vigencia</button><button className="btn" disabled={busy} onClick={() => { if (!confirm(m.status === 'suspended' ? '¿Restaurar como pendiente? Tendrás que enviar una nueva invitación.' : '¿Suspender el beneficio e invalidar la invitación?')) return; void run(async () => { await api({ action: m.status === 'suspended' ? 'restore' : 'suspend', id: m.id }); await load(); }); }}>{m.status === 'suspended' ? 'Restaurar' : 'Suspender'}</button></div>
        {expiryId === m.id && <form onSubmit={e => { e.preventDefault(); void run(async () => { await api({ action: 'expiry', id: m.id, expiresAt: couponDateBoundary(expiry, true) }); setExpiryId(''); await load(); }); }}><label>Válida hasta<input className="field" type="date" value={expiry} onChange={e => setExpiry(e.target.value)} /></label><p>Deja la fecha vacía para quitar el vencimiento.</p><button className="btn" disabled={busy}>Guardar vigencia</button> <button type="button" className="btn" onClick={() => setExpiryId('')}>Cancelar</button></form>}
      </article>)}
      {cursor && <button className="btn" disabled={busy} onClick={() => void run(() => load(groupId, cursor))}>Cargar más socios</button>}
        </> : <p>Elige una alianza o equipo para ver sus miembros e invitaciones.</p>}
      </> },
      { key: "alta", label: "Añadir socios", content: <>
    <details><summary>Crear un grupo de socios</summary><form onSubmit={e => { e.preventDefault(); void run(async () => { const r = await api({ action: 'group', partner, team }); await load(r.groupId); setGroupId(r.groupId); setPartner(''); setTeam(''); }); }} style={{ ...grid, marginTop: 12 }}>
      <label style={label}>Partner<input className="field" required maxLength={80} value={partner} onChange={e => setPartner(e.target.value)} placeholder="SOCIO" /></label>
      <label style={label}>Equipo (opcional)<input className="field" maxLength={80} value={team} onChange={e => setTeam(e.target.value)} placeholder="General si no hay equipos" /></label>
      <button className="btn" disabled={busy}>Crear grupo</button>
    </form></details>
    <label style={label}>Partner / equipo<select className="field" disabled={busy} value={groupId} onChange={e => setGroupId(e.target.value)}><option value="">Selecciona un grupo</option>{groups.map(g => <option key={g.id} value={g.id}>{g.partner} · {g.team || 'General'}</option>)}</select></label>
        {groupId ? <>
      <form onSubmit={e => { e.preventDefault(); void run(async () => { const r = await api({ action: 'import', groupId, emails, expiresAt: couponDateBoundary(end, true) }); setNotice(`${r.added} socios añadidos. ${r.existing} ya existían y conservaron su estado. Todavía no se han enviado correos.`); setEmails(''); await load(); }); }} style={{ display: 'grid', gap: 12 }}>
        <label style={label}>Añadir uno o varios correos<textarea className="field" rows={4} required maxLength={24000} value={emails} onChange={e => setEmails(e.target.value)} placeholder={'socio@ejemplo.com\notro@ejemplo.com'} /></label>
        <p style={{ margin: 0, fontSize: 13 }}>Pega hasta 100 correos por vez, separados por comas o saltos de línea. {parsed.emails.length} únicos · {parsed.duplicates} repetidos omitidos.</p>
        {!!parsed.invalid.length && <p role="alert">Revisa: {parsed.invalid.join(', ')}</p>}
        <label style={label}>Membresía válida hasta (opcional)<input className="field" type="date" value={end} onChange={e => setEnd(e.target.value)} /></label>
        <p style={{ margin: 0, fontSize: 12 }}>La vigencia se aplica a los nuevos socios. Si la dejas vacía, seguirá activa hasta que la suspendas. Fechas en horario de Nueva York.</p>
        <button className="btn" disabled={busy || !parsed.emails.length || parsed.emails.length > 100 || !!parsed.invalid.length}>Guardar socios sin enviar</button>
      </form>        </> : <p>Crea o selecciona un grupo antes de añadir socios.</p>}
      </> },
      { key: "carnets", label: "Revisar carnets", content: <SocioApplications expanded groups={groups} onChange={() => load()} /> },
    ]} />
  </section>;
}
