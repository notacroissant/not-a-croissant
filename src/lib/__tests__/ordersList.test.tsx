// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import OrdersList from '@/components/admin/OrdersList';
import type { Order } from '../types';
const order = (id: string, patch: Partial<Order> = {}) => ({ id, orderNum: id, customerName: `Cliente ${id}`, customerEmail: `${id}@example.com`, customerPhone: '2125551234', items: [], totalCents: 3000, status: 0, paymentStatus: 'pending', paymentMethod: 'zelle', fulfillment: 'pickup', createdAt: 1000, confirmedDate: '2026-10-10', ...patch }) as Order;
let host: HTMLDivElement, root: Root;
const orders = [order('older'), order('newer', { createdAt: 2000, fulfillment: 'delivery', address: { line1: '10 Test St', line2: null, city: 'New York', zip: '10001', instructions: null, lat: null, lng: null }, zelleProofUrl: 'proof' }), order('closed', { status: 4, paymentStatus: 'paid' }), order('test', { adminNote: 'Pedido de prueba' })];
const buttons = () => [...host.querySelectorAll('button')];
const rows = () => buttons().filter(b => b.getAttribute('aria-label')?.startsWith('Abrir pedido'));
async function select(label: string, value: string) { const input = [...host.querySelectorAll('label')].find(l => l.textContent?.startsWith(label))!.querySelector('select')!; await act(async () => { input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); }); }
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it('shows newest active orders first with payment, delivery and the pending task, and opens in place', async () => {
 const open = vi.fn(); await act(async () => root.render(<OrdersList orders={orders} unread={['newer']} onOpen={open} />));
 expect(rows().map(b => b.getAttribute('aria-label'))).toEqual(['Abrir pedido newer de Cliente newer','Abrir pedido older de Cliente older']);
 expect(rows()[0].textContent).toContain('Revisar comprobante'); expect(rows()[0].textContent).toContain('NUEVO'); expect(rows()[0].textContent).toContain('Delivery'); expect(rows()[0].textContent).toContain('$30.00');
 await act(async () => rows()[0].click()); expect(open).toHaveBeenCalledWith(orders[1]); expect(rows()).toHaveLength(2);
});
it('combines delivery filters and views, then restores the active queue', async () => {
 await act(async () => root.render(<OrdersList orders={orders} unread={['newer']} onOpen={() => {}} />));
 await select('Entrega', 'delivery'); expect(rows()).toHaveLength(1);
 await select('Vista', 'done'); expect(rows()).toHaveLength(0); expect(host.textContent).toContain('No hay pedidos en esta vista');
 await act(async () => buttons().find(b => b.textContent === 'Restablecer vista')!.click()); expect(rows()).toHaveLength(2);
 await act(async () => buttons().find(b => b.textContent?.startsWith('Todos'))!.click()); expect(rows()).toHaveLength(4);
});
it('applies incoming new-order navigation and preserves search on live updates', async () => {
 const seed = { q: '2125551234', n: 1, filter: 'new' as const };
 await act(async () => root.render(<OrdersList orders={orders} unread={['newer']} seed={seed} onOpen={() => {}} />)); expect(rows()).toHaveLength(1);
 await act(async () => root.render(<OrdersList orders={[...orders, order('latest', { createdAt: 3000 })]} unread={['newer','latest']} seed={seed} onOpen={() => {}} />));
 expect(rows()[0].textContent).toContain('latest'); expect(rows()).toHaveLength(2); expect(host.querySelector('input')?.value).toBe('2125551234');
});


it('filters tasks without losing search or treating edited paid balances as settled', async () => {
 const list = [order('address', { fulfillment: 'delivery', address: null }), order('date', { confirmedDate: null }), order('receipt', { zelleProofUrl: 'proof' }), order('balance', { status: 4, paymentStatus: 'paid', balanceDueCents: 500 }), order('failed', { paymentStatus: 'failed' })];
 await act(async () => root.render(<OrdersList orders={list} unread={[]} onOpen={() => {}} />));
 for (const [label,id] of [['Revisar dirección','address'],['Fecha por confirmar','date'],['Revisar comprobantes','receipt']]) {
   await act(async () => buttons().find(b => b.textContent?.startsWith(label))!.click());
   expect(rows()).toHaveLength(1); expect(rows()[0].textContent).toContain(id);
 }
 await act(async () => buttons().find(b => b.textContent?.startsWith('Por cobrar'))!.click());
 expect(rows()).toHaveLength(5);
 expect(rows().find(b => b.textContent?.includes('Cliente balance'))?.textContent).toContain('Por cobrar $5.00');
 expect(rows().find(b => b.textContent?.includes('Cliente failed'))?.textContent).toContain('Pago fallido');
});
