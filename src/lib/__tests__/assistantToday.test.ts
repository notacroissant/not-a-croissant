import { describe, it, expect } from 'vitest';
import { todayFacts } from '../assistantToday';
import { kitchenConfig, toKitchenOrder, type KitchenData } from '../kitchen';
import { validateAssistantRequest } from '../businessAssistant';
import type { Order } from '../types';
const date = '2026-10-26';
const order = (id: string, patch: Partial<Order> = {}) => toKitchenOrder({ id, orderNum: id, customerName: 'PRIVATE NAME', customerEmail: 'PRIVATE EMAIL', status: 0, paymentStatus: 'pending', fulfillment: 'delivery', pickupDate: date, items: [], ...patch } as Order, {}, kitchenConfig(), '', '', 'admin', true);
const data = (orders: KitchenData['orders'], complete = true): KitchenData => ({ date, orders, complete, config: kitchenConfig(), products: [], role: 'admin', syncedAt: 0 });
describe('today summary facts', () => {
  it('separates review, overdue and undated without calling unpaid reservations preparation', () => {
    const result = todayFacts(data([order('today'), order('late', { pickupDate: '2026-10-25' }), order('undated', { pickupDate: null })]), 3, 2);
    const facts = Object.fromEntries(result.facts.map(f => [f.id, f.value]));
    expect(facts['today-orders']).toBe('1'); expect(facts['today-review']).toBe('1'); expect(facts['today-overdue']).toBe('1'); expect(facts['today-undated']).toBe('1'); expect(facts['today-whatsapp']).toBe('3');
    expect(facts['today-order-0']).toContain('Por revisar');
    expect(JSON.stringify(result)).not.toContain('PRIVATE');
  });
  it('excludes cancelled, refunded, delivered and QA orders; warns on partial reads', () => {
    const views = [order('cancelled', { cancelledAt: 1 }), order('refunded', { paymentStatus: 'refunded' }), order('done', { status: 4 }), toKitchenOrder({ id: 'qa', orderNum: 'QA', status: 0, pickupDate: date, items: [] } as unknown as Order, {}, kitchenConfig(), 'PRUEBA QA — NO PREPARAR', '', 'admin', true)];
    const result = todayFacts(data(views, false), 0, 0);
    expect(result.facts.find(f => f.id === 'today-orders')?.value).toBe('0');
    expect(result.warnings.join(' ')).toContain('incompleta');
  });
  it('bounds order details and accepts today without client dates', () => {
    expect(todayFacts(data(Array.from({ length: 40 }, (_, i) => order(String(i)))), 0, 0).facts.filter(f => f.id.startsWith('today-order-'))).toHaveLength(30);
    const request = validateAssistantRequest({ mode: 'today', question: 'Hoy', requestId: 'r', from: 'garbage', to: 'garbage' });
    expect(request.from).toBe(request.to); expect(request.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
