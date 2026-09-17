// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: actor }) }));
const actor = { getIdToken: async () => 'test-admin' };
vi.mock('@/components/ui/Sheet', () => ({ default: ({ open, children, footer }: { open: boolean; children: React.ReactNode; footer?: React.ReactNode }) => open ? <div role="dialog">{children}{footer}</div> : null }));
import BusinessAssistant from '@/components/admin/BusinessAssistant';
let container: HTMLDivElement, root: Root;
const meta = { configured: true, accounts: [{ id: 'bank', name: 'Banco', type: 'asset', money: true }, { id: 'packaging', name: 'Empaque', type: 'expense', money: false }], products: [], recipes: [] };
const answer = { id: 'a'.repeat(64), createdAt: Date.now(), answer: 'Borrador para revisar.', factIds: [], facts: [], warnings: [], draft: { description: 'Cajas', amountCents: 3500, date: '2026-09-01', categoryId: 'packaging' } };
beforeEach(() => {
  vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  history.replaceState(null, '', '/app/admin'); container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify(url === '/api/admin/accounting' ? { id: 'saved' } : init?.method === 'POST' ? answer : meta), { status: 200 })));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const button = (text: string) => [...document.querySelectorAll('button')].find(b => b.textContent === text)!;
async function open() { await act(async () => root.render(<BusinessAssistant />)); await act(async () => button('Asistente IA').click()); }
async function change(select: HTMLSelectElement, value: string) { await act(async () => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); }); }
it('does not generate on open and makes expense posting a separate explicit reviewed action', async () => {
  await open(); expect(vi.mocked(fetch).mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  expect(document.querySelector('select')).toBeNull();
  await act(async () => button('Prepara un gasto de 35 dólares por cajas. Lo pagué hoy.').click());
  await act(async () => document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(document.body.textContent).toContain('Borrador de gasto');
  expect(vi.mocked(fetch).mock.calls.some(([url]) => url === '/api/admin/accounting')).toBe(false);
  const bank = [...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.text === 'Selecciona la cuenta'))!;
  await change(bank, 'bank');
  const save = [...document.querySelectorAll('button')].find(b => b.textContent?.startsWith('Confirmar gasto'))!;
  expect(save.disabled).toBe(true);
  await act(async () => (document.querySelector('input[type="checkbox"]') as HTMLInputElement).click());
  expect(save.disabled).toBe(false);
  await act(async () => document.querySelectorAll('form')[0].dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  const call = vi.mocked(fetch).mock.calls.find(([url]) => url === '/api/admin/accounting')!;
  expect(JSON.parse(call[1]!.body as string)).toMatchObject({ requestId: `ai_${answer.id}`, amountCents: 3500, accountId: 'bank', kind: 'expense' });
  expect(document.body.textContent).toContain('Este gasto ya se registró');
});
it('shows a truthful disabled state when there is no configured model connection', async () => {
  vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ ...meta, configured: false })));
  await open(); expect(document.body.textContent).toContain('Falta activar la conexión con OpenAI');
  await act(async () => button('¿Cómo van las cuentas este mes?').click()); expect(button('Enviar').disabled).toBe(true);
});
it('sends follow-ups with a server-owned parent and resets context for a new conversation', async () => {
  vi.mocked(fetch).mockImplementation(async (_url, init) => new Response(JSON.stringify(init?.method === 'POST' ? { ...answer, id: JSON.parse(init.body as string).question.includes('pasada') ? 'b'.repeat(64) : answer.id, draft: null, question: JSON.parse(init.body as string).question } : meta)));
  await open(); await act(async () => button('¿Cómo van las cuentas este mes?').click());
  await act(async () => document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  const textarea = document.querySelector('textarea')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, '¿Y la semana pasada?'); textarea.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  const calls = vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST');
  expect(JSON.parse(calls[1][1]!.body as string)).toMatchObject({ mode: 'auto', question: '¿Y la semana pasada?', parentId: answer.id });
  await act(async () => button('Nueva conversación').click());
  expect(document.body.textContent).not.toContain('Borrador para revisar.'); expect(location.search).not.toContain('assistant=');
});
