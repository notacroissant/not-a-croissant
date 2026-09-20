import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { blankInvoice } from '../purchaseInvoice';
vi.mock('server-only', () => ({}));
vi.mock('../audit', () => ({ auditLog: vi.fn(async () => {}) }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
let db: FirebaseFirestore.Firestore;
let mutate: typeof import('../packagingCostsServer').mutatePackaging, read: typeof import('../packagingCostsServer').packagingData, ingredient: typeof import('../ingredientCostsServer').mutateIngredient;
const actor = { uid: 'test-admin' };
const link = { action: 'link', sourceType: 'entry', sourceId: 'invoice', lineIndex: 0, materialId: 'box', unitsPerPurchaseUnit: 250, version: 0 };
const foodLink = { action: 'link', sourceType: 'entry', sourceId: 'invoice', lineIndex: 0, ingredientId: 'food', content: 250, contentUnit: 'unit', version: 0 };
const p = { action: 'presentation', id: 'p', name: 'Docena', recipeId: 'r', pieces: 12, version: 0, lines: [{ materialId: 'box', quantity: 1, per: 'presentation' }] };
beforeAll(async () => { if (!enabled) return;
  db = getFirestore(getApps().find(a => a.name === 'packaging') ?? initializeApp({ projectId: 'demo-nac-packaging' }, 'packaging'));
  ({ mutatePackaging: mutate, packagingData: read } = await import('../packagingCostsServer')); ingredient = (await import('../ingredientCostsServer')).mutateIngredient;
});
beforeEach(async () => { if (!enabled) return; for (const col of await db.listCollections()) await db.recursiveDelete(col);
  await db.doc('costPackagingMaterials/box').set({ name: 'Caja' }); await db.doc('costIngredients/food').set({ name: 'Food', baseUnit: 'unit' });
  await db.doc('costRecipes/r').set({ name: 'Clásica', yieldUnits: 12, lines: [], version: 1 });
  await db.doc('accountingEntries/invoice').set({ kind: 'expense', origin: 'manual', lines: [{ accountId: 'packaging', debit: 8000, credit: 0 }], invoice: { ...blankInvoice(), supplier: 'Synthetic', date: '2026-09-01', totalCents: 8000, items: [{ description: '250 boxes', quantity: 1, unit: 'pack', unitPriceCents: 8000, amountCents: 8000 }] } });
});
describe.skipIf(!enabled)('persisted packaging with no production accounts', () => {
  it('persists the catalog, unit conversion and presentation without changing ledger entries', async () => {
    const before = (await db.doc('accountingEntries/invoice').get()).data();
    await mutate(link, actor, db); await mutate(p, actor, db);
    const result = await read(db); expect(result.complete).toBe(true); expect(result.links[0]).toMatchObject({ unitsPerPurchaseUnit: 250, version: 1 }); expect(result.presentations[0]).toMatchObject({ pieces: 12, recipeId: 'r' });
    expect((await db.doc('accountingEntries/invoice').get()).data()).toEqual(before); expect((await db.collection('accountingEntries').get()).size).toBe(1);
  });
  it('makes retries idempotent and rejects stale edits', async () => {
    await mutate(link, actor, db); await mutate(link, actor, db);
    expect((await read(db)).links[0].version).toBe(1);
    await expect(mutate({ ...link, unitsPerPurchaseUnit: 500 }, actor, db)).rejects.toMatchObject({ status: 409 });
    await mutate(p, actor, db); await expect(mutate({ ...p, pieces: 6 }, actor, db)).rejects.toMatchObject({ status: 409 });
  });
  it('prevents one invoice line from being used for both ingredients and packaging in either direction', async () => {
    await mutate(link, actor, db); await expect(ingredient(foodLink, actor, db)).rejects.toMatchObject({ status: 409 });
    await mutate({ ...link, materialId: null, version: 1 }, actor, db);
    await ingredient(foodLink, actor, db); await expect(mutate({ ...link, version: 2 }, actor, db)).rejects.toMatchObject({ status: 409 });
  });
  it('serializes competing ingredient and packaging links', async () => {
    const outcomes = await Promise.allSettled([mutate(link, actor, db), ingredient(foodLink, actor, db)]);
    expect(outcomes.filter(o => o.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter(o => o.status === 'rejected')).toHaveLength(1);
  });
  it('rejects reversed, unposted and invalid purchases or unknown materials', async () => {
    await db.doc('accountingEntries/invoice').update({ reversedBy: 'reversal' });
    await expect(mutate(link, actor, db)).rejects.toThrow();
    await expect(mutate({ ...link, sourceId: 'draft' }, actor, db)).rejects.toThrow();
    await expect(mutate({ ...link, materialId: 'missing' }, actor, db)).rejects.toThrow();
    await expect(mutate({ ...p, recipeId: 'missing' }, actor, db)).rejects.toThrow();
  });
});
