// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { promotionMetrics } from '../promotionMetrics';
const auth = vi.hoisted(() => ({ getToken: vi.fn(async () => 'admin-token') }));
vi.mock('@/context/AuthContext', () => ({ useAuth: () => auth }));
import PromotionMetrics from '@/components/admin/PromotionMetrics';
let node: HTMLDivElement, root: Root;
const response = promotionMetrics([{ id: 'one', orderNum: '#0001', createdAt: Date.now(), couponCode: 'PARTNER10', totalCents: 2700, discountCents: 300, paymentStatus: 'paid' }], '2026-10-01', '2026-10-11');
beforeEach(() => {
  vi.clearAllMocks(); (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => response })));
  node = document.createElement('div'); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.unstubAllGlobals(); });
it('loads authenticated metrics and opens order details', async () => {
  await act(async () => root.render(createElement(PromotionMetrics, { coupons: [] })));
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/api/admin/coupons/metrics?'), expect.objectContaining({ headers: { Authorization: 'Bearer admin-token' }, cache: 'no-store' }));
  expect(node.textContent).toContain('$27.00');
  expect(node.textContent).not.toContain('#0001');
  await act(async () => [...node.querySelectorAll('button')].find(b => b.textContent === 'PARTNER10')!.click());
  expect(node.textContent).toContain('#0001');
  expect(node.textContent).toContain('Pagado');
});
it('shows a retryable failure and disables export instead of reporting zero revenue', async () => {
  vi.mocked(fetch).mockRejectedValueOnce(new Error('No se pudo obtener el informe.'));
  await act(async () => root.render(createElement(PromotionMetrics, { coupons: [] })));
  expect(node.querySelector('[role=alert]')?.textContent).toContain('No se pudo obtener el informe.');
  expect([...node.querySelectorAll('button')].find(b => b.textContent === 'Exportar CSV')!.disabled).toBe(true);
  await act(async () => [...node.querySelectorAll('button')].find(b => b.textContent === 'Reintentar')!.click());
  expect(node.textContent).toContain('$27.00');
});

it('publishes confirmed reports to the overview and clears them on a failed refresh', async () => {
  const onReport = vi.fn();
  await act(async () => root.render(createElement(PromotionMetrics, { coupons: [], onReport })));
  expect(onReport).toHaveBeenLastCalledWith(response);
  vi.mocked(fetch).mockRejectedValueOnce(new Error('Sin conexión.'));
  await act(async () => node.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(onReport).toHaveBeenLastCalledWith(null);
  expect(node.querySelector('[role=alert]')?.textContent).toContain('Sin conexión.');
  expect(node.querySelector('table')).toBeNull();
});
