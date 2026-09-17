"use client";
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import Sheet from '@/components/ui/Sheet';
import { ledgerToday, moneyCents, type LedgerAccount } from '@/lib/accounting';
import { money, type AssistantMeta, type AssistantMode, type AssistantResult, type ExpenseProposal } from '@/lib/businessAssistant';
import styles from './BusinessAssistant.module.css';

const examples: Record<AssistantMode, string> = {
  query: '¿Qué gastos destacan en este período y qué falta revisar?',
  expense: 'Prepara un gasto de 35 dólares por cajas. Lo pagué hoy.',
  production: 'Organiza lo que falta preparar para esta fecha y señala lo que requiere revisión.',
};
export default function BusinessAssistant() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false), [meta, setMeta] = useState<AssistantMeta | null>(null), [mode, setMode] = useState<AssistantMode>('query');
  const [question, setQuestion] = useState(''), [from, setFrom] = useState(`${ledgerToday().slice(0, 7)}-01`), [to, setTo] = useState(ledgerToday());
  const [recipeId, setRecipeId] = useState(''), [productId, setProductId] = useState(''), [result, setResult] = useState<AssistantResult | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [savedId, setSavedId] = useState('');
  const lock = useRef(false), attempt = useRef<{ key: string; id: string } | null>(null);
  useEffect(() => { const id = new URL(location.href).searchParams.get('assistant'); if (id && /^[a-f0-9]{64}$/.test(id)) { setSavedId(id); setOpen(true); } }, []);
  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;
    async function load() {
      try {
        const headers = { Authorization: `Bearer ${await user!.getIdToken()}` };
        const res = await fetch('/api/admin/assistant', { headers }); const data = await res.json(); if (!res.ok) throw new Error(data.error);
        if (!cancelled) setMeta(data);
        if (savedId) { const saved = await fetch(`/api/admin/assistant?id=${savedId}`, { headers }); const answer = await saved.json(); if (!saved.ok) throw new Error(answer.error); if (!cancelled) setResult(answer); }
      } catch (e) { if (!cancelled) setError(e instanceof Error ? e.message : 'No se pudo abrir el asistente.'); }
    }
    void load(); return () => { cancelled = true; };
  }, [open, user, savedId]);
  async function ask() {
    if (lock.current || !user || !meta?.configured) return;
    lock.current = true; setBusy(true); setError(''); setResult(null);
    const input = { mode, question, from: mode === 'query' ? from : to, to, recipeId, productId };
    const key = JSON.stringify(input);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    try {
      const res = await fetch('/api/admin/assistant', { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, requestId: attempt.current.id }) });
      const data = await res.json(); if (!res.ok) throw new Error(data.error || 'No se pudo completar la consulta.');
      setSavedId(''); setResult(data); const url = new URL(location.href); url.searchParams.set('assistant', data.id); history.replaceState(null, '', url);
      attempt.current = null;
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo completar la consulta.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <><button className="btn" onClick={() => setOpen(true)}>Asistente IA</button><Sheet open={open} onClose={() => { if (!busy) setOpen(false); }} title="Asistente de NOT" subtitle="Consultas, borradores y producción">
    <div className={styles.workspace}>
      <p>Consulta tus registros o prepara una propuesta para revisar. Cada consulta usa una nueva lectura de los datos.</p>
      {!meta && !error && <p role="status">Comprobando conexión…</p>}
      {meta && !meta.configured && <div className={styles.notice}>Falta activar la conexión con OpenAI. Este asistente todavía no puede responder. La lectura de facturas sigue funcionando.</div>}
      <form onSubmit={e => { e.preventDefault(); void ask(); }}><fieldset disabled={busy}>
        <label>¿Qué necesitas?<select value={mode} onChange={e => { setMode(e.target.value as AssistantMode); setQuestion(''); setError(''); }}><option value="query">Consultar mis cuentas</option><option value="expense">Preparar un gasto</option><option value="production">Planificar producción</option></select></label>
        <div className={styles.dates}>{mode === 'query' && <label>Desde<input type="date" value={from} required onChange={e => setFrom(e.target.value)} /></label>}<label>{mode === 'production' ? 'Fecha de producción' : 'Hasta'}<input type="date" value={to} required onChange={e => setTo(e.target.value)} /></label></div>
        {mode === 'production' && <><label>Producto para calcular tandas (opcional)<select value={productId} onChange={e => setProductId(e.target.value)}><option value="">Ver producción sin calcular tandas</option>{meta?.products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><label>Receta que corresponde a ese producto<select value={recipeId} onChange={e => setRecipeId(e.target.value)}><option value="">Selecciona una receta</option>{meta?.recipes.map(r => <option key={r.id} value={r.id}>{r.name} · {r.yieldUnits} piezas</option>)}</select></label></>}
        <label>Tu consulta<textarea value={question} onChange={e => setQuestion(e.target.value)} maxLength={2000} rows={4} required placeholder={examples[mode]} /></label>
        <button type="button" className={styles.link} onClick={() => setQuestion(examples[mode])}>Usar ejemplo</button>
        <p className={styles.caption}>Al consultar, el texto y los datos necesarios se procesan con OpenAI. No incluyas claves ni datos de tarjetas. El asistente no cambia pedidos ni realiza pagos.</p>
        <button className="btn btn-primary" disabled={!meta?.configured || !question.trim() || busy}>{busy ? 'Consultando…' : mode === 'expense' ? 'Preparar borrador' : 'Consultar'}</button>
      </fieldset></form>
      {busy && <p role="status">Leyendo los datos y preparando la respuesta…</p>}
      {error && <div role="alert" className={styles.notice}>{error}<br /><button className={styles.link} disabled={busy} onClick={() => { attempt.current = null; setError(''); setSavedId(''); }}>Preparar una nueva consulta</button></div>}
      {result && <section aria-label="Respuesta del asistente" className={styles.response}>
        <p className={styles.caption}>Consulta del {new Date(result.createdAt).toLocaleString('es-US', { timeZone: 'America/New_York' })} · Nueva York. Los registros pueden haber cambiado.</p>
        {result.warnings.map(w => <p key={w} className={styles.notice}>{w}</p>)}
        <p className={styles.answer}>{result.answer}</p>
        {result.factIds.length > 0 && <div><h3>Referencias utilizadas</h3>{result.facts.filter(f => result.factIds.includes(f.id)).map(f => <div className={styles.fact} key={f.id}><strong>{f.label}</strong><span>{f.value}</span><a href={f.href}>Abrir apartado →</a></div>)}</div>}
        <details><summary>Ver los datos consultados</summary>{result.facts.map(f => <p key={f.id}><strong>{f.label}:</strong> {f.value}</p>)}</details>
        {result.draft && meta && <ExpenseDraft key={result.id} id={result.id} draft={result.draft} accounts={meta.accounts} />}
      </section>}
    </div>
  </Sheet></>;
}

function ExpenseDraft({ id, draft, accounts }: { id: string; draft: ExpenseProposal; accounts: LedgerAccount[] }) {
  const { user } = useAuth();
  const [description, setDescription] = useState(draft.description), [amount, setAmount] = useState(draft.amountCents === null ? '' : String(draft.amountCents / 100)), [date, setDate] = useState(draft.date || '');
  const [categoryId, setCategoryId] = useState(draft.categoryId || ''), [accountId, setAccountId] = useState(''), [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [saved, setSaved] = useState(false), [error, setError] = useState('');
  const lock = useRef(false);
  const cents = moneyCents(amount);
  async function save() {
    if (lock.current || !confirmed || !user || !cents || saved) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const response = await fetch('/api/admin/accounting', { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'entry', kind: 'expense', requestId: `ai_${id}`, description, amountCents: cents, date, categoryId, accountId, reference: 'Revisado desde asistente IA' }) });
      const body = await response.json(); if (!response.ok) throw new Error(body.error || 'No se pudo guardar.'); setSaved(true);
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <section><h3>Borrador de gasto · revisión obligatoria</h3>{saved ? <p role="status">Gasto guardado en el libro. <a href="/app/admin?s=gastos">Ver movimientos →</a></p> : <form onSubmit={e => { e.preventDefault(); void save(); }}><fieldset disabled={busy} onChange={() => setConfirmed(false)}>
    <label>Concepto<input value={description} maxLength={300} required onChange={e => setDescription(e.target.value)} /></label>
    <div className={styles.dates}><label>Importe en USD<input type="number" min="0.01" max="10000000" step="0.01" value={amount} required onChange={e => setAmount(e.target.value)} /></label><label>Fecha del pago<input type="date" value={date} max={ledgerToday()} required onChange={e => setDate(e.target.value)} /></label></div>
    <label>Categoría<select value={categoryId} required onChange={e => setCategoryId(e.target.value)}><option value="">Revisa la categoría</option>{accounts.filter(a => a.type === 'expense' && !a.archived).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    <label>Cuenta desde la que pagaste<select value={accountId} required onChange={e => setAccountId(e.target.value)}><option value="">Selecciona la cuenta</option>{accounts.filter(a => a.money && !a.archived && a.type === 'asset').map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    <p className={styles.caption}>Si todavía no lo pagaste, regístralo en <a href="/app/admin?s=pagos">Por cobrar y pagar</a>. Puedes subir el comprobante desde Movimientos.</p>
  </fieldset><label className={styles.check}><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />Revisé los datos, el pago ya ocurrió y este gasto no está registrado.</label>
    {error && <p role="alert" className={styles.notice}>{error}</p>}<button className="btn btn-primary" disabled={busy || !confirmed || !cents || !accountId || !categoryId || !date}>{busy ? 'Guardando…' : `Confirmar gasto${cents ? ` de ${money(cents)}` : ''}`}</button>
  </form>}</section>;
}
