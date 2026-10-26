"use client";
import { useRef, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import type { WhatsappOrderDraft as Draft } from '@/lib/whatsappOrderDraft';
import { NuevoPedidoForm } from './ManualOrderForm';
export default function WhatsAppOrderDraft({ threadId, messageId, linked, onCreate, onCreated }: { threadId: string; messageId: string; linked: boolean; onCreate: (payload: Record<string, unknown>) => Promise<string | null>; onCreated: (id: string) => void }) {
  const { getToken } = useAuth();
  const [draft, setDraft] = useState<Draft | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(''), [open, setOpen] = useState(0);
  const lock = useRef(false), attempt = useRef<string | null>(null);
  async function generate() {
    if (lock.current || linked) return;
    if (draft) { setOpen(n => n + 1); return; }
    lock.current = true; setBusy(true); setError(''); attempt.current ||= crypto.randomUUID();
    try {
      const token = await getToken(); if (!token) throw new Error('Inicia sesión de nuevo.');
      const response = await fetch('/api/admin/assistant/whatsapp-order', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ threadId, messageId, requestId: attempt.current }), signal: AbortSignal.timeout(60_000) });
      const data = await response.json(); if (!response.ok) throw new Error(data.error || 'No se pudo preparar el borrador.');
      setDraft(data); setOpen(n => n + 1);
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo preparar el borrador.'); }
    finally { lock.current = false; setBusy(false); }
  }
  return <div style={{ marginTop: 10, overflowWrap: 'anywhere' }}>
    <button type="button" className="btn" disabled={busy || linked} onClick={() => void generate()} style={{ minHeight: 44, whiteSpace: 'normal' }}>{busy ? 'Preparando borrador…' : draft ? 'Revisar borrador IA' : 'Preparar pedido con IA'}</button>
    {!draft && !linked && <small style={{ display: 'block' }}>Envía solo este texto a la IA para revisarlo. No envía una respuesta al cliente.</small>}
    {busy && <p role="status">Interpretando este mensaje…</p>}
    {error && <div role="alert"><p>{error}</p><button type="button" className="btn" disabled={busy || linked} onClick={() => { attempt.current = null; void generate(); }}>Nueva consulta</button></div>}
    {draft && <NuevoPedidoForm key={draft.id} aiDraft={draft} autoOpen={open} showTrigger={false} onCreate={onCreate} onCreated={onCreated} />}
  </div>;
}
