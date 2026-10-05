// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kitchenDemo } from '../kitchenDemo';
import TodayProduction from '@/components/admin/TodayProduction';
vi.mock('@/components/kitchen/useKitchen', () => ({ useKitchen: (date: string) => ({ data: kitchenDemo(date), stale: false, online: true }) }));
let host: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it('opens an order from a production queue without changing pages', async () => {
  const open = vi.fn();
  await act(async () => root.render(<TodayProduction date="2026-10-10" onOpenOrder={open} />));
  const ready = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Listos para entregar'))!;
  await act(async () => ready.click());
  const order = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('DEMO-104'))!;
  expect(order).toBeTruthy(); expect(open).not.toHaveBeenCalled();
  await act(async () => order.click()); expect(open).toHaveBeenCalledWith('demo-3');
  expect(host.textContent).toContain('Ocultar lista');
});
