// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import PackagingCosts from '@/components/admin/accounting/PackagingCosts';
import { blankInvoice } from '../purchaseInvoice';
import { emptyPackaging, type PackagingData } from '../packagingCosts';
const actor = { getIdToken: async () => 'test-admin' };
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: actor }) }));
let host: HTMLDivElement, root: Root, catalog: PackagingData, calls: Record<string, unknown>[];
const props = { recipes: [{ id: 'r', name: 'Clásica', yieldUnits: 12, version: 1, lines: [{ ingredientId: 'f', quantity: 1, unit: 'g' as const, note: '' }] }], ingredients: [{ id: 'f', name: 'Harina', baseUnit: 'g' as const }], ingredientLinks: [{ id: 'f-link', sourceType: 'bill' as const, sourceId: 'food', lineIndex: 0, ingredientId: 'f', content: 1, contentUnit: 'g' as const, version: 1 }], sources: [
  { sourceType: 'bill' as const, sourceId: 'food', invoice: { ...blankInvoice(), supplier: 'Food', date: '2026-01-01', items: [{ description: 'Harina', quantity: 1, unit: 'bag', unitPriceCents: 576, amountCents: 576 }] } },
], costsAvailable: true, disabled: false, demo: false };
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent === label)!;
const input = (label: string) => [...host.querySelectorAll('label')].find(l => l.textContent?.startsWith(label))!.querySelector('input,select')! as HTMLInputElement | HTMLSelectElement;
async function fill(label: string, value: string) { const el = input(label); await act(async () => { Object.getOwnPropertyDescriptor(el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(el, value); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); }); }
async function click(label: string) { await act(async () => button(label).click()); }
async function confirm() { await act(async () => (input('Confirmo que este costo') as HTMLInputElement).click()); }
async function open() { await act(async () => root.render(<PackagingCosts {...props} />)); await click('Packaging y costo final'); }
async function add() { await click('Añadir costo manual'); await fill('Material para costo manual', 'box'); }
beforeEach(() => {
  vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); calls = [];
  catalog = { ...emptyPackaging(), materials: [{ id: 'box', name: 'Caja' }], presentations: [{ id: 'p', name: 'Docena', recipeId: 'r', pieces: 12, version: 1, lines: [{ materialId: 'box', quantity: 1, per: 'presentation' }] }] };
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    expect(url).toBe('/api/admin/accounting/packaging');
    if (init.method === 'POST') { const body = JSON.parse(init.body); calls.push(body);
      if (body.action === 'manual-cost' || body.action === 'clear-manual-cost') catalog.materials = catalog.materials.map(m => m.id === body.materialId ? { ...m, manualCost: body.action === 'clear-manual-cost' ? null : { quantity: body.quantity, amountCents: body.amountCents, date: body.date, note: body.note }, manualCostVersion: (m.manualCostVersion ?? 0) + 1 } : m);
      return new Response(JSON.stringify({ id: body.materialId }));
    }
    return new Response(JSON.stringify(catalog));
  }));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('saves without a boxes invoice, recalculates the dozen and persists the actual editable values', async () => {
  await open(); expect(host.textContent).toContain('Por docena: Pendiente'); await add();
  await fill('Cantidad total de unidades', '250'); await fill('Costo total · USD', '80.00'); await fill('Fecha de referencia', '2026-01-01'); await fill('Nota del costo', 'Sin factura');
  expect(host.textContent).toContain('$0.320000'); expect(button('Guardar costo manual').disabled).toBe(true);
  await confirm(); await click('Guardar costo manual');
  expect(calls).toEqual([{ action: 'manual-cost', materialId: 'box', version: 0, quantity: 250, amountCents: 8000, date: '2026-01-01', note: 'Sin factura', confirmed: true }]);
  expect(host.textContent).toContain('Por docena: $6.08'); expect(host.textContent).toContain('Incluye costos manuales');
  await click('Packaging y costo final'); await click('Packaging y costo final'); await click('Editar costo manual de Caja');
  expect(input('Cantidad total de unidades').value).toBe('250'); expect(input('Costo total · USD').value).toBe('80.00');
  await fill('Cantidad total de unidades', '500'); await confirm(); await click('Guardar costo manual');
  expect(calls[1]).toMatchObject({ action: 'manual-cost', version: 1, quantity: 500 }); expect(host.textContent).toContain('Por docena: $5.92');
  vi.spyOn(window, 'confirm').mockReturnValue(true); await click('Quitar costo manual de Caja');
  expect(calls[2]).toEqual({ action: 'clear-manual-cost', materialId: 'box', version: 2, confirmed: true }); expect(host.textContent).toContain('Por docena: Pendiente');
});
it('rejects invalid totals and quantities, and resets confirmation after editing', async () => {
  await open(); await add(); await fill('Cantidad total de unidades', '250'); await fill('Costo total · USD', '80.001');
  await confirm(); expect(button('Guardar costo manual').disabled).toBe(true); await click('Guardar costo manual'); expect(calls).toHaveLength(0);
  await fill('Costo total · USD', '80.00'); expect((input('Confirmo que este costo') as HTMLInputElement).checked).toBe(false);
  await confirm(); await fill('Cantidad total de unidades', '0'); expect(button('Guardar costo manual').disabled).toBe(true); expect(calls).toHaveLength(0);
});
it('keeps edited input when the server reports a stale-version conflict', async () => {
  await open(); await add(); await fill('Cantidad total de unidades', '250'); await fill('Costo total · USD', '80'); await confirm();
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'El costo manual cambió. Actualiza packaging.' }), { status: 409 })));
  await click('Guardar costo manual'); expect(host.textContent).toContain('El costo manual cambió'); expect(input('Costo total · USD').value).toBe('80');
});
it('never confirms old totals when the write succeeds but the catalog refresh fails', async () => {
  catalog.materials[0].manualCost = { quantity: 250, amountCents: 8000, date: '2026-01-01', note: '' }; catalog.materials[0].manualCostVersion = 1;
  await open(); expect(host.textContent).toContain('Por docena: $6.08'); await click('Editar costo manual de Caja'); await fill('Costo total · USD', '90'); await confirm();
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => init.method === 'POST' ? new Response('{}') : new Response('{"error":"offline"}', { status: 503 })));
  await click('Guardar costo manual'); expect(host.textContent).toContain('El cambio se guardó'); expect(host.textContent).toContain('Por docena: Pendiente'); expect(host.textContent).not.toContain('Por docena: $6.08');
});
