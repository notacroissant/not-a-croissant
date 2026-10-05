// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useNewAdminOrders } from '@/components/admin/useNewAdminOrders';
import { sortAdminOrders } from '../adminOrderSort';
import type { Order } from '../types';
const order = (id: string, createdAt: number, patch: Partial<Order> = {}) => ({ id, orderNum: `NOT-${id}`, customerName: 'Customer', createdAt, status: 0, paymentStatus: 'pending', ...patch }) as Order;
let host: HTMLDivElement, root: Root, result: ReturnType<typeof useNewAdminOrders>;
function Probe({ orders, uid = 'admin', ready = true }: { orders: Order[]; uid?: string; ready?: boolean }) { result = useNewAdminOrders(orders, uid, ready); return <span>{result.unread.join(',')}</span>; }
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); localStorage.clear(); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it('puts newly received orders first independently of fulfillment date or status', () => {
  const old = order('old', 100, { confirmedDate: '2026-10-05', status: 0 });
  const newer = order('new', 200, { confirmedDate: '2026-10-20', status: 2 });
  expect(sortAdminOrders([old, newer]).map(o => o.id)).toEqual(['new', 'old']);
  expect(sortAdminOrders([old, newer], 'oldest').map(o => o.id)).toEqual(['old', 'new']);
  expect(sortAdminOrders([newer, old], 'delivery').map(o => o.id)).toEqual(['old', 'new']);
});

it('persists opened orders and does not label loaded history or status updates as new', async () => {
  const now = Date.now(), first = order('first', now - 1000);
  await act(async () => root.render(<Probe orders={[first]} />));
  expect(result.unread).toEqual(['first']);
  await act(async () => result.markSeen('first'));
  await act(async () => root.render(<Probe orders={[{ ...first, status: 2 }, order('history', now - 100000000)]} />));
  expect(result.unread).toEqual([]);
  await act(async () => root.render(<Probe key="reload" orders={[first]} />));
  expect(result.unread).toEqual([]);
  await act(async () => root.render(<Probe key="reload" orders={[first, order('fresh', now)]} />));
  expect(result.unread).toEqual(['fresh']);
});

it('handles simultaneous arrivals, hides test/cancelled orders and separates user reading state', async () => {
  const now = Date.now(), first = order('first', now);
  await act(async () => root.render(<Probe orders={[first]} />));
  await act(async () => result.markSeen('first'));
  const list = [first, order('same-time', now), order('cancelled', now + 1, { cancelledAt: now }), order('test', now + 2, { adminNote: 'Pedido de prueba' })];
  await act(async () => root.render(<Probe orders={list} />));
  expect(result.unread).toEqual(['same-time']);
  await act(async () => root.render(<Probe uid="another-admin" orders={[first]} />));
  expect(result.unread).toEqual(['first']);
});
