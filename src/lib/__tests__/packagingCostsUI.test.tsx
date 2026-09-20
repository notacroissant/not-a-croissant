// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import PackagingCosts from '@/components/admin/accounting/PackagingCosts';
import { blankInvoice } from '../purchaseInvoice';
import { emptyPackaging, type PackagingData } from '../packagingCosts';
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: actor }) }));
const actor = { getIdToken: async () => 'test-admin' };
let host: HTMLDivElement, root: Root, catalog: PackagingData, calls: Record<string, unknown>[];
const props = { recipes: [{ id: 'r', name: 'Clásica', yieldUnits: 12, version: 1, lines: [{ ingredientId: 'f', quantity: 1, unit: 'g' as const, note: '' }] }], ingredients: [{ id: 'f', name: 'Harina', baseUnit: 'g' as const }], ingredientLinks: [{ id: 'f-link', sourceType: 'bill' as const, sourceId: 'food', lineIndex: 0, ingredientId: 'f', content: 1, contentUnit: 'g' as const, version: 1 }], sources: [
  { sourceType: 'bill' as const, sourceId: 'boxes', invoice: { ...blankInvoice(), supplier: 'Boxes', date: '2026-09-01', items: [{ description: 'Pack 250 cajas', quantity: 1, unit: 'pack', unitPriceCents: 8000, amountCents: 8000 }] } },
  { sourceType: 'bill' as const, sourceId: 'food', invoice: { ...blankInvoice(), supplier: 'Food', date: '2026-09-01', items: [{ description: 'Harina', quantity: 1, unit: 'bag', unitPriceCents: 576, amountCents: 576 }] } },
], costsAvailable: true, disabled: false, demo: false };
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent === label)!;
const input = (label: string) => [...host.querySelectorAll('label')].find(l => l.textContent?.startsWith(label))!.querySelector('input,select')! as HTMLInputElement | HTMLSelectElement;
async function fill(label: string, value: string) { const el = input(label); await act(async () => { Object.getOwnPropertyDescriptor(el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value')!.set!.call(el, value); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); }); }
async function click(label: string) { await act(async () => button(label).click()); }
beforeEach(() => {
  vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); host = document.createElement('div'); document.body.append(host); root = createRoot(host); calls = [];
  catalog = { ...emptyPackaging(), materials: [{ id: 'box', name: 'Caja' }] };
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    if (init.method === 'POST') { const body = JSON.parse(init.body); calls.push(body);
      if (body.action === 'presentation') catalog.presentations = [{ ...body, version: 1 }];
      if (body.action === 'link') catalog.links = [{ ...body, id: 'link', version: 1 }];
      return new Response(JSON.stringify({ id: body.id || 'link' }));
    }
    return new Response(JSON.stringify(catalog));
  }));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
it('loads packaging only on demand, links a pack, saves a dozen and reopens its actual quantities', async () => {
  await act(async () => root.render(<PackagingCosts {...props} />)); expect(fetch).not.toHaveBeenCalled();
  await click('Packaging y costo final');
  await fill('Producto de factura para packaging', 'bill:boxes:0'); await fill('Material de packaging', 'box'); await fill('Unidades de material por', '250');
  await act(async () => (input('Confirmé el material') as HTMLInputElement).click()); await click('Guardar vínculo de packaging');
  expect(calls[0]).toMatchObject({ sourceId: 'boxes', materialId: 'box', unitsPerPurchaseUnit: 250 });
  await click('Crear presentación'); await fill('Nombre de la presentación', 'Caja docena'); await fill('Receta para esta presentación', 'r'); await fill('Material 1', 'box');
  await click('Guardar presentación');
  expect(calls[1]).toMatchObject({ action: 'presentation', pieces: 12, lines: [{ materialId: 'box', quantity: 1, per: 'presentation' }] });
  expect(host.textContent).toContain('Por docena: $6.08'); expect(host.textContent).not.toContain('Costo directo pendiente');
  await click('Editar presentación Caja docena'); expect(input('Medialunas por presentación').value).toBe('12'); expect(input('Cantidad de material 1').value).toBe('1');
});
it('does not double-count a line already used as an ingredient', async () => {
  await act(async () => root.render(<PackagingCosts {...props} />)); await click('Packaging y costo final'); await fill('Producto de factura para packaging', 'bill:food:0');
  expect(host.textContent).toContain('Esta línea está vinculada a un ingrediente'); expect(button('Guardar vínculo de packaging').disabled).toBe(true);
});
it('marks totals unavailable after a successful write but failed refresh', async () => {
  catalog.links = [{ id: 'link', sourceType: 'bill', sourceId: 'boxes', lineIndex: 0, materialId: 'box', unitsPerPurchaseUnit: 250, version: 1 }];
  catalog.presentations = [{ id: 'p', name: 'Caja docena', recipeId: 'r', pieces: 12, lines: [{ materialId: 'box', quantity: 1, per: 'presentation' }], version: 1 }];
  await act(async () => root.render(<PackagingCosts {...props} />)); await click('Packaging y costo final'); expect(host.textContent).toContain('Por docena: $6.08');
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => init.method === 'POST' ? new Response('{}') : new Response('{"error":"offline"}', { status: 503 })));
  await fill('Nombre del material', 'Sticker'); await click('Crear material');
  expect(host.textContent).toContain('El cambio se guardó'); expect(host.textContent).toContain('Por docena: Pendiente'); expect(host.textContent).not.toContain('Por docena: $6.08');
});
