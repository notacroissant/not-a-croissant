// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
// Unit tests render the list without an authenticated app shell.
vi.mock("@/context/AuthContext", () => ({
  useAuth: () => ({ isAdmin: false, getToken: async () => null }),
}));
import OrdersList from '@/components/admin/OrdersList';
import type { Order } from '../types';
const order = (id: string, patch: Partial<Order> = {}) => ({ id, orderNum: id, customerName: `Cliente ${id}`, customerEmail: `${id}@example.com`, customerPhone: '2125551234', items: [], totalCents: 3000, status: 0, paymentStatus: 'pending', paymentMethod: 'zelle', fulfillment: 'pickup', createdAt: 1000, confirmedDate: '2026-10-10', ...patch }) as Order;
let host: HTMLDivElement, root: Root;
const orders = [order('older'), order('newer', { createdAt: 2000, fulfillment: 'delivery', address: { line1: '10 Test St', line2: null, city: 'New York', zip: '10001', instructions: null, lat: null, lng: null }, zelleProofUrl: 'proof' }), order('closed', { status: 4, paymentStatus: 'paid' }), order('test', { adminNote: 'Pedido de prueba' })];
const buttons = () => [...host.querySelectorAll('button')];
const rows = () => buttons().filter(b => b.getAttribute('aria-label')?.startsWith('Abrir pedido'));
async function select(label: string, value: string) { const input = [...host.querySelectorAll('label')].find(l => l.textContent?.startsWith(label))!.querySelector('select')!; await act(async () => { input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); }); }
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.useRealTimers(); });
it('shows newest active orders first with payment, delivery and the pending task, and opens in place', async () => {
 const open = vi.fn(); await act(async () => root.render(<OrdersList orders={orders} unread={['newer']} onOpen={open} />));
 expect(rows().map(b => b.getAttribute('aria-label'))).toEqual(['Abrir pedido newer de Cliente newer','Abrir pedido older de Cliente older']);
 expect(rows()[0].textContent).toContain('Revisar comprobante'); expect(rows()[0].textContent).toContain('NUEVO'); expect(rows()[0].textContent).toContain('A domicilio'); expect(rows()[0].textContent).toContain('$30.00');
 expect(rows()[1].textContent).toContain('EN ESPERA'); expect(rows()[1].textContent).toContain('Zelle · sin comprobante');
 await act(async () => rows()[0].click()); expect(open).toHaveBeenCalledWith(orders[1]); expect(rows()).toHaveLength(2);
});
it('provides a distinct waiting-for-Zelle-receipt filter without hiding saved orders', async () => {
 await act(async () => root.render(<OrdersList orders={orders} unread={[]} onOpen={() => {}} />));
 await select('Vista','waiting');
 expect(rows()).toHaveLength(1);
 expect(rows()[0].textContent).toContain('older');
 expect(host.textContent).toContain('Zelle sin comprobante');
 await select('Vista','all'); expect(rows()).toHaveLength(4);
});
it('combines delivery filters and views, then restores the active queue', async () => {
 await act(async () => root.render(<OrdersList orders={orders} unread={['newer']} onOpen={() => {}} />));
 await select('Tipo de entrega', 'delivery'); expect(rows()).toHaveLength(1);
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
 for (const [filter,id] of [['address','address'],['coordinar','date'],['proof','receipt']]) {
   await select('Vista', filter);
   expect(rows()).toHaveLength(1); expect(rows()[0].textContent).toContain(id);
 }
 await select('Vista', 'pending');
 expect(rows()).toHaveLength(5);
 expect(rows().find(b => b.textContent?.includes('Cliente balance'))?.textContent).toContain('Por cobrar $5.00');
 expect(rows().find(b => b.textContent?.includes('Cliente failed'))?.textContent).toContain('Pago fallido');
});

const datedOrders = () => [
 order('yesterday', { confirmedDate: '2026-10-22', createdAt: Date.parse('2026-10-23T03:59:59Z') }),
 order('today', { confirmedDate: '2026-10-23', createdAt: Date.parse('2026-10-23T04:00:00Z') }),
 order('requested', { confirmedDate: null, pickupDate: '2026-10-23', createdAt: Date.parse('2026-10-24T03:59:59Z') }),
 order('rescheduled', { confirmedDate: '2026-10-24', pickupDate: '2026-10-23', createdAt: Date.parse('2026-10-23T16:00:00Z'), fulfillment: 'delivery' }),
 order('undated', { confirmedDate: null, pickupDate: null, createdAt: Date.parse('2026-10-24T04:00:00Z') }),
];
const rowIds = () => rows().map(row => row.getAttribute('aria-label')!.split(' ')[2]);
async function inputValue(label: string, value: string) {
 const input = [...host.querySelectorAll('label')].find(l => l.textContent === label)!.querySelector('input')!;
 await act(async () => {
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
   input.dispatchEvent(new Event('input', { bubbles: true }));
   input.dispatchEvent(new Event('change', { bubbles: true }));
 });
}
function freezeToday() { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-23T16:00:00Z')); }

it('lets staff switch between delivery and received dates, with scoped counts and a clear summary', async () => {
 freezeToday();
 await act(async () => root.render(<OrdersList orders={datedOrders()} unread={[]} onOpen={() => {}} />));
 await select('Período', 'today');
 expect(rowIds()).toEqual(['requested', 'today']);
 expect(host.querySelector('[role="status"]')?.textContent).toContain('Entrega o retiro: 23 de octubre de 2026');
 expect(buttons().find(b => b.textContent?.startsWith('Activos'))?.textContent).toBe('Activos 2');
 await select('Filtrar por fecha de', 'created');
 expect(rowIds()).toEqual(['requested', 'rescheduled', 'today']);
 expect(host.querySelector('[role="status"]')?.textContent).toContain('Entrada del pedido: 23 de octubre de 2026');
 expect(rows().every(row => row.querySelector('time') && !row.querySelector('time')!.className.includes('received'))).toBe(true);
});

it('combines a custom date range, delivery type and sorting without losing them on live updates', async () => {
 freezeToday(); const list = datedOrders();
 const render = (orders: Order[]) => root.render(<OrdersList orders={orders} unread={[]} onOpen={() => {}} historyIncomplete />);
 await act(async () => render(list));
 await select('Período', 'range'); await inputValue('Desde', '2026-10-22'); await inputValue('Hasta', '2026-10-24');
 await select('Tipo de entrega', 'delivery'); await select('Ordenar por', 'delivery');
 expect(rowIds()).toEqual(['rescheduled']); expect(host.textContent).toContain('Hay historial sin cargar');
 await act(async () => render([...list, order('live', { confirmedDate: '2026-10-22', fulfillment: 'delivery' })]));
 expect(rowIds()).toEqual(['live', 'rescheduled']);
 expect((host.querySelector('input[type="date"]') as HTMLInputElement).value).toBe('2026-10-22');
 await act(async () => buttons().find(b => b.textContent === 'Restablecer vista')!.click());
 expect(rows()).toHaveLength(6); expect(host.querySelector('input[type="date"]')).toBeNull();
});

it('handles an invalid range and a day with no results as distinct states', async () => {
 freezeToday();
 await act(async () => root.render(<OrdersList orders={datedOrders()} unread={[]} onOpen={() => {}} />));
 await select('Período', 'range'); await inputValue('Hasta', '2026-10-22');
 expect(rows()).toHaveLength(0); expect(host.querySelector('[role="alert"]')?.textContent).toContain('igual o posterior');
 expect(host.textContent).not.toContain('No hay pedidos en esta vista');
 expect(host.querySelector('input[aria-invalid="true"]')).not.toBeNull();
 await select('Período', 'day'); await inputValue('Día', '2026-10-30');
 expect(host.querySelector('[role="alert"]')).toBeNull(); expect(host.textContent).toContain('No hay pedidos en esta vista');
 await inputValue('Día', '2026-10-24'); expect(rowIds()).toEqual(['rescheduled']);
});

it('shows undated orders separately and clears dates when arriving from another work queue', async () => {
 freezeToday();
 const list = datedOrders();
 await act(async () => root.render(<OrdersList orders={list} unread={[]} onOpen={() => {}} />));
 await select('Período', 'undated'); expect(rowIds()).toEqual(['undated']);
 await select('Filtrar por fecha de', 'created'); expect(rows()).toHaveLength(5);
 expect(host.querySelector('option[value="undated"]')).toBeNull();
 await select('Período', 'today');
 await act(async () => root.render(<OrdersList orders={list} unread={[]} onOpen={() => {}} seed={{ q: 'yesterday', n: 1, filter: 'all' }} />));
 expect(rowIds()).toEqual(['yesterday']); expect(host.querySelector('[role="status"]')?.textContent).toContain('Todas las fechas');
});

it('keeps Today tied to the current New York day while the panel stays open', async () => {
 vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-24T03:59:30Z'));
 await act(async () => root.render(<OrdersList orders={datedOrders()} unread={[]} onOpen={() => {}} />));
 await select('Período', 'today'); expect(rowIds()).toEqual(['requested', 'today']);
 await act(async () => vi.advanceTimersByTime(60_000));
 expect(rowIds()).toEqual(['rescheduled']);
});
