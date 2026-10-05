// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import type { Order } from '../types';
vi.mock('@/components/admin/usePaymentDates', () => ({ usePaymentDates: () => {} }));
import WebsiteSales from '@/components/admin/WebsiteSales';
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('fetch', vi.fn()); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it('filters customer orders separately from manual orders without querying bank accounting', async () => {
  const rows = ['app', 'manual'].map((source, i) => ({ id: source, orderNum: `ORDER-${source}`, source, customerName: `Customer ${i}`, totalCents: (i + 1) * 1000, paidAt: Date.now(), paymentStatus: 'paid', paymentMethod: 'zelle', deliveryFeeCents: 0, items: [] })) as unknown as Order[];
  await act(async () => root.render(createElement(WebsiteSales, { orders: rows })));
  expect(host.textContent).toContain('ORDER-manual');
  const select = host.querySelector('select')!;
  await act(async () => { select.value = 'app'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(host.textContent).toContain('ORDER-app');
  expect(host.textContent).not.toContain('ORDER-manual');
  expect(host.textContent).not.toContain('Te entra al banco');
  expect(host.textContent).not.toContain('Conciliar');
  expect(fetch).not.toHaveBeenCalled();
});
