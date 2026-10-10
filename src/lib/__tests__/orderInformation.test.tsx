// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import OrderInformation from '@/components/OrderInformation';
import { publicStoreConfig } from '../storeConfig';

const state = vi.hoisted(() => ({ fulfillment: 'pickup', date: '', loading: false, error: false, capacity: null as number | null }));
vi.mock('@/context/CartContext', () => ({ useCart: () => ({
  qty: {}, catalog: [], fulfillment: state.fulfillment, preferredDate: state.date,
  setPreferredDate: vi.fn(), setFulfillment: vi.fn(), timeSlot: '', setTimeSlot: vi.fn(),
}) }));
vi.mock('@/components/useStoreConfig', () => ({ useStoreConfig: vi.fn() }));
vi.mock('@/components/TimeSlotPicker', () => ({ default: () => null }));
vi.mock('@/components/useAgenda', async importOriginal => ({
  ...await importOriginal<typeof import('@/components/useAgenda')>(),
  useAgenda: () => ({ cargando: state.loading, error: state.error, dias: [
    { fecha: '2026-10-06', estado: 'libre', quedan: null },
    { fecha: '2026-10-07', estado: 'libre', quedan: null },
    { fecha: '2026-10-10', estado: 'libre', quedan: state.capacity },
    { fecha: '2026-10-11', estado: 'libre', quedan: null },
    { fecha: '2026-10-17', estado: 'lleno', quedan: 0 },
  ] }),
}));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  Object.assign(state, { fulfillment: 'pickup', date: '', loading: false, error: false, capacity: null });
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-10-04T16:00:00Z'));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function render(choose = false, locale: 'es' | 'en' = 'en') {
  await act(async () => root.render(createElement(OrderInformation, {
    store: { ...publicStoreConfig(), preordersOpen: true, loading: false, error: false, deliveryDays: [0, 6], deliveryExceptions: {} },
    locale, choose,
  })));
}
it('separates homepage pickup dates from weekend delivery regardless of cart selection', async () => {
  for (const fulfillment of ['pickup', 'delivery']) {
    state.fulfillment = fulfillment;
    await render();
    const pickup = host.querySelector('[aria-label="Next pickup dates"]')!;
    const delivery = host.querySelector('[aria-label="Next delivery dates"]')!;
    expect(pickup.textContent).toContain('Oct 6');
    expect(delivery.textContent).toContain('Oct 10');
    expect(delivery.textContent).toContain('Oct 11');
    expect(delivery.textContent).not.toContain('Oct 6');
    expect(delivery.textContent).not.toContain('Oct 7');
    expect(delivery.textContent).not.toContain('Oct 17');
    expect(host.textContent).not.toContain('Additional dates may be enabled');
  }
});
it('requires capacity for a full delivery minimum even before a cart is filled', async () => {
  state.capacity = 0.5;
  await render();
  expect(host.querySelector('[aria-label="Next delivery dates"]')!.textContent).not.toContain('Oct 10');
  expect(host.querySelector('[aria-label="Next pickup dates"]')!.textContent).toContain('Oct 10');
});
it('labels the selected shop calendar and hides date suggestions on lookup failure', async () => {
  state.fulfillment = 'delivery';
  await render(true, 'es');
  expect(host.querySelector('[aria-label="Próximas fechas para retiro"]')).toBeNull();
  expect(host.querySelector('[aria-label="Próximas fechas para delivery"]')).not.toBeNull();
  state.error = true;
  await render(true, 'es');
  expect(host.querySelector('.order-date-options')).toBeNull();
  expect(host.textContent).toContain('No pudimos consultar el cupo');
});

it('updates suggestions at the exact cutoff and preserves an expired selected date with a warning', async () => {
  vi.setSystemTime(new Date('2026-10-05T03:59:59.999Z'));
  state.date = '2026-10-06';
  await render(true);
  const input = () => host.querySelector<HTMLInputElement>('input[type="date"]')!;
  const suggestions = () => host.querySelector('[aria-label="Next pickup dates"]')!.textContent;
  expect(input().min).toBe('2026-10-06');
  expect(suggestions()).toContain('Oct 6');
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(input().getAttribute('aria-invalid')).toBe('false');
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(input().min).toBe('2026-10-07');
  expect(input().value).toBe('2026-10-06');
  expect(input().getAttribute('aria-invalid')).toBe('true');
  expect(suggestions()).not.toContain('Oct 6');
  expect(suggestions()).toContain('Oct 7');
  expect(host.querySelector('[role="status"]')!.textContent).toContain('2026-10-07');
});

it.each(['focus', 'pageshow', 'visibilitychange'])('refreshes a suspended tab on %s without relying on a timer firing', async event => {
  state.date = '2026-10-06';
  await render(true, 'es');
  vi.setSystemTime(new Date('2026-10-07T16:00:00Z'));
  expect(host.querySelector<HTMLInputElement>('input[type="date"]')!.min).toBe('2026-10-06');
  await act(async () => {
    if (event === 'visibilitychange') {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      document.dispatchEvent(new Event(event));
    } else window.dispatchEvent(new Event(event));
  });
  const input = host.querySelector<HTMLInputElement>('input[type="date"]')!;
  expect(input.min).toBe('2026-10-09');
  expect(input.value).toBe('2026-10-06');
  expect(host.textContent).toContain('2026-10-09');
  expect(host.querySelector('[aria-label="Próximas fechas para retiro"]')!.textContent).not.toContain('7 oct');
});

it('uses the shifted cutoff during the New York fall-back day instead of waiting for local midnight', async () => {
  vi.setSystemTime(new Date('2026-11-01T04:59:59.999Z'));
  state.date = '2026-11-02';
  await render(true);
  expect(host.querySelector<HTMLInputElement>('input[type="date"]')!.min).toBe('2026-11-02');
  await act(async () => { await vi.advanceTimersByTimeAsync(2); });
  const input = host.querySelector<HTMLInputElement>('input[type="date"]')!;
  expect(input.min).toBe('2026-11-03');
  expect(input.value).toBe('2026-11-02');
  expect(input.getAttribute('aria-invalid')).toBe('true');
  expect(host.textContent).toContain('2026-11-03');
});
