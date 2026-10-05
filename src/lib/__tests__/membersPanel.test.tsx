// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ getToken: async () => 'admin-token' }) }));
import MembersTab from '@/components/admin/MembersTab';
const group = { id: 'a'.repeat(64), partner: 'SOCIO', team: 'A' };
const members = ['one@example.test', 'two@example.test'].map((email, i) => ({ id: String(i + 1).repeat(64), groupId: group.id, email, partner: 'SOCIO', team: 'A', status: 'pending', expiresAt: null, deliveryStatus: null }));
let node: HTMLDivElement, root: Root;
const api = vi.fn(async (_url: unknown, init?: RequestInit) => {
  if (init?.method === 'POST') return new Response(JSON.stringify({ ok: true, status: 'sent' }));
  return new Response(JSON.stringify({ groups: [group], members: String(_url).includes('groupId=') ? members : [], nextCursor: null }));
});
beforeEach(async () => {
  api.mockClear(); vi.stubGlobal('fetch', api);
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
  await act(async () => root.render(createElement(MembersTab)));
  await act(async () => { const s = node.querySelector('select')!; s.value = group.id; s.dispatchEvent(new Event('change', { bubbles: true })); });
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.unstubAllGlobals(); });
const click = async (text: string) => { const btn = [...node.querySelectorAll('button')].find(b => b.textContent === text)!; expect(btn).toBeTruthy(); await act(async () => btn.click()); };
it('bulk selection opens a recipient review without sending any email', async () => {
  await click('Seleccionar pendientes visibles'); await click('Revisar invitaciones (2)');
  const review = node.querySelector('[aria-label="Revisar envío"]')!;
  expect(review.textContent).toContain('one@example.test'); expect(review.textContent).toContain('two@example.test');
  expect(api.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
});
it('individual invitation sends only the reviewed member after explicit send', async () => {
  await click('Invitar individualmente');
  expect(node.querySelector('[aria-label="Revisar envío"]')?.textContent).not.toContain('two@example.test');
  await click('Enviar invitación');
  const calls = api.mock.calls.filter(([, init]) => init?.method === 'POST');
  expect(calls).toHaveLength(1);
  expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ action: 'send', id: members[0].id, locale: 'es' });
  expect(node.textContent).toContain('1 aceptadas por el proveedor');
});
