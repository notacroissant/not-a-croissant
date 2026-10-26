// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ getToken: async () => 'token' }) }));
vi.mock('next/dynamic', () => ({ default: () => () => <button>Asistente IA</button> }));
import DailyBrief from '@/components/admin/DailyBrief';
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it('loads only on demand, shows timestamp and navigable current facts, preserves result on failure', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({ answer: 'Revisa dos pedidos.', createdAt: Date.now(), facts: [{ id: 'a', label: 'Pedido NAC-QA', value: 'Por revisar', href: '/app/admin?s=pedidos&q=NAC-QA' }], warnings: ['Lectura parcial.'] }))).mockRejectedValueOnce(new Error('Sin red')));
  await act(async () => root.render(<DailyBrief />)); expect(fetch).not.toHaveBeenCalled();
  expect(host.querySelectorAll('button')).toHaveLength(1);
  expect(host.querySelector('section')).toBeNull();
  await act(async () => host.querySelector('button')!.click());
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => host.querySelector('section button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(host.textContent).toContain('Los datos pueden haber cambiado'); expect(host.textContent).toContain('Lectura parcial');
  expect(host.querySelector('a')?.getAttribute('href')).toContain('NAC-QA');
  expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body)).mode).toBe('today');
  await act(async () => host.querySelector('section button')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Sin red'); expect(host.textContent).toContain('Revisa dos pedidos');
  await act(async () => host.querySelector('button')!.click());
  expect(host.querySelector('section')).toBeNull(); expect(host.querySelector('button')!.getAttribute('aria-expanded')).toBe('false');
  await act(async () => host.querySelector('button')!.click());
  expect(host.textContent).toContain('Revisa dos pedidos'); expect(fetch).toHaveBeenCalledTimes(2);
});
