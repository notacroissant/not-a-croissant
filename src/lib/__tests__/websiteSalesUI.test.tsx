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
it('opens the dedicated analytics section without mounting its tracker or duplicating its dashboard', async () => {
  const onAnalytics = vi.fn();
  await act(async () => root.render(createElement(WebsiteSales, { orders: [], onAnalytics })));
  const button = [...host.querySelectorAll('button')].find(button => button.textContent === 'Abrir Analítica web')!;
  await act(async () => button.click());
  expect(onAnalytics).toHaveBeenCalledOnce();
  expect(host.querySelector('[aria-label="Analítica web"]')).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});
it('filters customer orders separately from manual orders without querying bank accounting', async () => {
  const rows = ['app', 'manual'].map((source, i) => ({ id: source, orderNum: `ORDER-${source}`, source, customerName: `Customer ${i}`, totalCents: (i + 1) * 1000, paidAt: Date.now(), paymentStatus: 'paid', paymentMethod: 'zelle', deliveryFeeCents: 0, items: [] })) as unknown as Order[];
  const open = vi.fn();
  await act(async () => root.render(createElement(WebsiteSales, { orders: rows, onOpen: open })));
  expect(host.textContent).toContain('ORDER-manual');
  const select = host.querySelector('select')!;
  await act(async () => { select.value = 'app'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(host.textContent).toContain('ORDER-app');
  expect(host.textContent).not.toContain('ORDER-manual');
  expect(host.textContent).not.toContain('Te entra al banco');
  expect(host.textContent).not.toContain('Conciliar');
  await act(async () => (host.querySelector('[aria-label="Abrir pedido ORDER-app"]') as HTMLButtonElement).click());
  expect(open).toHaveBeenCalledWith(rows[0]);
  expect(select.value).toBe("app");
  expect(fetch).not.toHaveBeenCalled();
});

it('shows an unresolved historical invoice fee as pending rather than a confirmed zero', async () => {
  const order = { id: 'old-invoice', orderNum: 'OLD-1', customerName: 'Historical customer', totalCents: 3000, paidAt: Date.now(), paymentStatus: 'refunded', paymentMethod: 'card', stripeInvoiceId: 'in_old', stripeInvoiceStatus: 'paid', items: [] } as unknown as Order;
  await act(async () => root.render(createElement(WebsiteSales, { orders: [order] })));
  expect(host.textContent).toContain('comisión pendiente de verificar');
  expect(host.textContent).toContain('Ingreso provisional después de comisiones');
  expect(host.textContent).not.toContain('Comisiones registradas');

  await act(async () => root.render(createElement(WebsiteSales, { orders: [{ ...order, stripeInvoicePaymentSource: 'stripe', stripeFeeCents: 117 }] })));
  expect(host.textContent).not.toContain('comisión pendiente de verificar');
  expect(host.textContent).toContain('Comisiones registradas');
});

