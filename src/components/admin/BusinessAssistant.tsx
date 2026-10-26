"use client";
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import Sheet from '@/components/ui/Sheet';
import { ledgerToday, moneyCents, type LedgerAccount } from '@/lib/accounting';
import { money, type AssistantMeta, type AssistantResult, type ExpenseProposal } from '@/lib/businessAssistant';
import styles from './BusinessAssistant.module.css';

const examples = ['¿Qué necesita mi atención hoy?', '¿Cómo van las cuentas este mes?', 'Prepara un gasto de 35 dólares por cajas. Lo pagué hoy.', '¿Qué falta preparar para mañana?'];
export default function BusinessAssistant() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false), [meta, setMeta] = useState<AssistantMeta | null>(null);
  const [question, setQuestion] = useState(''), [turns, setTurns] = useState<AssistantResult[]>([]), [hasOlder, setHasOlder] = useState(false);
  const [busy, setBusy] = useState(false), [loading, setLoading] = useState(false), [pendingQuestion, setPendingQuestion] = useState(''), [error, setError] = useState(''), [savedId, setSavedId] = useState('');
  const lock = useRef(false), attempt = useRef<{ key: string; id: string } | null>(null), composer = useRef<HTMLTextAreaElement>(null), latestMessage = useRef<HTMLDivElement>(null);
  useEffect(() => { const id = new URL(location.href).searchParams.get('assistant'); if (id && /^[a-f0-9]{64}$/.test(id)) { setSavedId(id); setOpen(true); } }, []);
  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false; setLoading(true);
    async function load() {
      try {
        const headers = { Authorization: `Bearer ${await user!.getIdToken()}` };
        const res = await fetch('/api/admin/assistant', { headers }); const data = await res.json(); if (!res.ok) throw new Error(data.error);
        if (!cancelled) setMeta(data);
        if (savedId) { const saved = await fetch(`/api/admin/assistant?id=${savedId}&thread=1`, { headers }); const thread = await saved.json(); if (!saved.ok) throw new Error(thread.error); if (!cancelled) { setTurns(thread.turns); setHasOlder(thread.hasOlder); } }
      } catch (e) { if (!cancelled) setError(e instanceof Error ? e.message : 'No se pudo abrir el asistente.'); }
      finally { if (!cancelled) setLoading(false); }
    }
    void load(); return () => { cancelled = true; };
  }, [open, user, savedId]);
  useEffect(() => { if (open && turns.length) latestMessage.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }); }, [open, turns.length]);
  function startNew() {
    if (lock.current || loading) return;
    setTurns([]); setHasOlder(false); setSavedId(''); setQuestion(''); setPendingQuestion(''); setError(''); attempt.current = null;
    const url = new URL(location.href); url.searchParams.delete('assistant'); history.replaceState(null, '', url); composer.current?.focus();
  }
  async function ask() {
    if (lock.current || loading || !user || !meta?.configured || !question.trim()) return;
    lock.current = true; setBusy(true); setError(''); setPendingQuestion(question.trim());
    const parent = turns.at(-1)?.id;
    const input = { mode: 'auto', question: question.trim(), ...(parent ? { parentId: parent } : {}) };
    const key = JSON.stringify(input);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    try {
      const res = await fetch('/api/admin/assistant', { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ ...input, requestId: attempt.current.id }) });
      const data = await res.json(); if (!res.ok) throw new Error(data.error || 'No se pudo completar la consulta.');
      setSavedId(''); setTurns(previous => [...previous, data].slice(-8)); if (turns.length >= 8) setHasOlder(true);
      setQuestion(''); setPendingQuestion(''); const url = new URL(location.href); url.searchParams.set('assistant', data.id); history.replaceState(null, '', url); attempt.current = null;
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo completar la consulta.'); }
    finally { lock.current = false; setBusy(false); }
  }
  const composerForm = <div className={styles.workspace}><form className={styles.composer} onSubmit={e => { e.preventDefault(); void ask(); }}><fieldset disabled={busy || loading}>
    <div className={styles.composerRow}><label>Mensaje<textarea ref={composer} value={question} onChange={e => setQuestion(e.target.value)} maxLength={2000} rows={2} required placeholder={turns.length ? 'Pregunta algo más…' : '¿Qué necesitas resolver?'} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void ask(); } }} /></label>
    <button className="btn btn-primary" disabled={!meta?.configured || !question.trim() || busy || loading}>{busy ? '…' : 'Enviar'}</button></div>
  </fieldset><p className={styles.caption}>Con OpenAI · Los gastos se guardan solo cuando los confirmas.</p></form></div>;
  return <><button className="btn" onClick={() => setOpen(true)}>Asistente IA</button><Sheet open={open} onClose={() => { if (!busy) setOpen(false); }} title="Asistente de NOT" subtitle="Tus pendientes, cuentas y producción" footer={composerForm}>
    <div className={styles.workspace}>
      <div className={styles.chatHeader}><span className={styles.caption}>Contexto de las últimas 8 consultas · Nueva York</span><button type="button" className={styles.link} disabled={busy || loading} onClick={startNew}>Nueva conversación</button></div>
      {loading && <p role="status">{savedId ? 'Recuperando conversación…' : 'Comprobando conexión…'}</p>}
      {meta && !meta.configured && <div className={styles.notice}>Falta activar la conexión con OpenAI. Este asistente todavía no puede responder. La lectura de facturas sigue funcionando.</div>}
      {!turns.length && !loading && <div className={styles.welcome}><h3>¿Qué necesitas resolver?</h3><p>Escríbelo como se lo contarías a alguien de tu equipo. Si falta un dato, te lo preguntaré.</p><div className={styles.suggestions}>{examples.map(example => <button type="button" key={example} disabled={busy} onClick={() => { setQuestion(example); composer.current?.focus(); }}>{example}</button>)}</div></div>}
      {hasOlder && <p className={styles.caption}>Mostrando las últimas 8 consultas. Repite cualquier dato anterior que necesites usar.</p>}
      <div className={styles.messages} role="log" aria-label="Conversación con el asistente" aria-live="polite" aria-relevant="additions">
        {turns.map((result, index) => <div key={result.id} className={styles.turn} ref={index === turns.length - 1 ? latestMessage : undefined}>
          <div className={styles.userMessage}><span className={styles.speaker}>Tú</span><p className={styles.answer}>{result.question || 'Consulta guardada'}</p></div>
          <section aria-label="Respuesta del asistente" className={styles.assistantMessage}><span className={styles.speaker}>NOT · Asistente</span>
            <p className={styles.answer}>{result.answer}</p>
            {result.context && result.context.mode !== 'clarify' && <p className={styles.caption}>{result.context.mode === 'expense' ? 'Propuesta de gasto' : result.context.mode === 'today' ? `Atención del ${result.context.to}` : result.context.mode === 'production' ? `Producción del ${result.context.to}` : `Período: ${result.context.from} a ${result.context.to}`}</p>}
            {result.warnings.map(w => <p key={w} className={styles.notice}>{w}</p>)}
            {result.facts.length > 0 && <details><summary>Fuentes y datos consultados{result.factIds.length ? ` · ${result.factIds.length} referencias` : ''}</summary>{result.facts.filter(f => result.factIds.includes(f.id)).map(f => <div className={styles.fact} key={f.id}><strong>{f.label}</strong><span>{f.value}</span><a href={f.href}>Abrir apartado →</a></div>)}<details><summary>Todos los datos de esta consulta</summary>{result.facts.map(f => <p key={f.id}><strong>{f.label}:</strong> {f.value}</p>)}</details></details>}
            {result.draft && meta && (result.expenseRecorded ? <p>Este gasto ya se registró. <a href="/app/admin?s=gastos">Ver movimientos →</a></p> : index === turns.length - 1 ? <ExpenseDraft id={result.id} draft={result.draft} accounts={meta.accounts} onSaved={() => setTurns(previous => previous.map(t => t.id === result.id ? { ...t, expenseRecorded: true } : t))} /> : <p className={styles.caption}>Borrador anterior. Pide retomarlo si aún necesitas registrarlo.</p>)}
            <span className={styles.timestamp}>{new Date(result.createdAt).toLocaleString('es-US', { timeZone: 'America/New_York' })} · Lectura de ese momento</span>
          </section>
        </div>)}
        {busy && <div className={styles.turn}><div className={styles.userMessage}><span className={styles.speaker}>Tú</span><p className={styles.answer}>{pendingQuestion}</p></div><p role="status" className={styles.thinking}>Revisando lo que necesitas y consultando los datos…</p></div>}
      </div>
      {error && <div role="alert" className={styles.notice}>{error}<br /><button className={styles.link} disabled={busy || loading} onClick={() => { attempt.current = null; setError(''); }}>Reintentar como nueva solicitud</button></div>}
    </div>
  </Sheet></>;
}

function ExpenseDraft({ id, draft, accounts, onSaved }: { id: string; draft: ExpenseProposal; accounts: LedgerAccount[]; onSaved: () => void }) {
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
      const body = await response.json(); if (!response.ok) throw new Error(body.error || 'No se pudo guardar.'); setSaved(true); onSaved();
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
