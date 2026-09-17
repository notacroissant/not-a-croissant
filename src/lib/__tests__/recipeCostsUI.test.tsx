// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import IngredientCosts from '@/components/admin/accounting/IngredientCosts';
import CostRecipes from '@/components/admin/accounting/CostRecipes';
import { demoAccounting, demoIngredientCatalog } from '@/components/admin/accounting/demo';
const actor = { getIdToken: async () => 'test-admin' };
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ user: actor }) }));
let container: HTMLDivElement, root: Root;
beforeEach(() => { vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); container = document.createElement('div'); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const button = (name: string) => [...container.querySelectorAll('button')].find(b => b.textContent === name)!;
it('does not call a saved recipe incomplete because a sales synchronization failed', async () => {
  const data = { ...demoAccounting(), complete: false, purchaseSourcesComplete: true };
  await act(async () => root.render(<IngredientCosts data={data} demo />));
  expect(container.textContent).toContain('Costo calculado');
  for (const text of ['Por medialuna', 'Por docena', 'Por masa completa', 'Receta guardada']) expect(container.textContent).toContain(text);
  expect(container.textContent).not.toContain('La lista está incompleta');
  expect(container.textContent).not.toContain('No se ha confirmado la lectura');
  await act(async () => root.render(<IngredientCosts data={{ ...data, purchaseSourcesComplete: false }} demo />));
  expect(container.textContent).toContain('No se ha confirmado la lectura');
  expect(container.textContent).toContain('Costo pendiente');
  expect(container.textContent).not.toContain('Costo calculado');
});
it('keeps saved quantities and serializes an explicitly entered conversion', async () => {
  const catalog = demoIngredientCatalog();
  const ingredients = [{ id: 'egg', name: 'Huevo', baseUnit: 'unit' as const }];
  const recipes = [{ ...catalog.recipes![0], lines: [{ ingredientId: 'egg', quantity: 120, unit: 'g' as const, note: '' }] }];
  const save = vi.fn(async () => true);
  await act(async () => root.render(<CostRecipes ingredients={ingredients} recipes={recipes} sources={[]} links={[]} costsAvailable save={save} disabled={false} />));
  expect(container.textContent).toContain('Falta equivalencia');
  await act(async () => button('Editar receta y equivalencias').click());
  const conversion = [...container.querySelectorAll('label')].find(l => l.textContent?.startsWith('Equivalencia'))!.querySelector('input')!;
  expect(conversion.value).toBe('');
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(conversion, '50'); conversion.dispatchEvent(new Event('input', { bubbles: true })); });
  await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(save).toHaveBeenCalledWith(expect.objectContaining({ yieldUnits: 32, lines: [{ ingredientId: 'egg', quantity: 120, unit: 'g', note: '', conversion: { baseUnit: 'unit', recipeUnitsPerBaseUnit: 50 } }] }));
});
it('does not keep confirming old totals if saving succeeds but refreshing the catalog fails', async () => {
  const catalog = demoIngredientCatalog(), data = demoAccounting();
  const invoice = data.invoiceDrafts![0].invoice;
  const fullData = { ...data, purchaseSourcesComplete: true, bills: [{ ...data.bills[0], id: 'demo-invoice', invoice }] };
  let reads = 0;
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    if (init.method === 'POST') return new Response(JSON.stringify({ ok: true }));
    reads += 1; return new Response(JSON.stringify(reads === 1 ? catalog : { error: 'Refresh failed' }), { status: reads === 1 ? 200 : 503 });
  }));
  await act(async () => root.render(<IngredientCosts data={fullData} demo={false} />));
  expect(container.textContent).toContain('Costo calculado');
  await act(async () => button('Editar receta y equivalencias').click());
  const recipeForm = [...container.querySelectorAll('form')].find(form => form.textContent?.includes('Guardar receta'))!;
  await act(async () => recipeForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  expect(container.textContent).toContain('Se guardó el cambio, pero falta actualizar');
  expect(container.textContent).not.toContain('Costo calculado');
});
