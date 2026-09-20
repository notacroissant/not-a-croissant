import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('../audit', () => ({ auditLog: vi.fn(async () => {}) }));
const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
let db: FirebaseFirestore.Firestore;
let mutate: typeof import('../packagingCostsServer').mutatePackaging, read: typeof import('../packagingCostsServer').packagingData;
const actor = { uid: 'test-admin' };
const body = { action: 'manual-cost', materialId: 'box', quantity: 250, amountCents: 8000, date: '2026-01-01', note: 'Sin factura', version: 0, confirmed: true };
beforeAll(async () => { if (!enabled) return;
  db = getFirestore(getApps().find(a => a.name === 'manual-packaging') ?? initializeApp({ projectId: 'demo-nac-manual-packaging' }, 'manual-packaging'));
  ({ mutatePackaging: mutate, packagingData: read } = await import('../packagingCostsServer'));
});
beforeEach(async () => { if (!enabled) return; for (const col of await db.listCollections()) await db.recursiveDelete(col);
  await db.doc('costPackagingMaterials/box').set({ name: 'Caja', createdBy: 'original' });
  for (const name of ['accountingEntries', 'accountingBills', 'accountingInvoiceDrafts', 'costRecipes', 'costPackagingPresentations', 'costIngredientLinks']) await db.doc(`${name}/untouched`).set({ sentinel: name });
});
const untouched = async () => Object.fromEntries(await Promise.all(['accountingEntries', 'accountingBills', 'accountingInvoiceDrafts', 'costRecipes', 'costPackagingPresentations', 'costIngredientLinks', 'costPackagingLinks'].map(async name => [name, (await db.collection(name).get()).docs.map(d => ({ id: d.id, ...d.data() }))])));
describe.skipIf(!enabled)('manual costs in an isolated demo database', () => {
  it('persists and reads the costing reference without creating invoices, expenses or modifying recipes', async () => {
    const before = await untouched();
    await mutate(body, actor, db);
    expect((await read(db)).materials.find(m => m.id === 'box')).toMatchObject({ name: 'Caja', manualCost: { quantity: 250, amountCents: 8000, date: '2026-01-01', note: 'Sin factura' }, manualCostVersion: 1 });
    expect(await untouched()).toEqual(before);
    expect((await db.doc('costPackagingMaterials/box').get()).data()?.createdBy).toBe('original');
  });
  it('makes a lost-response retry idempotent and rejects a different stale edit', async () => {
    await mutate(body, actor, db); await mutate(body, actor, db);
    expect((await read(db)).materials[0].manualCostVersion).toBe(1);
    await expect(mutate({ ...body, quantity: 500 }, actor, db)).rejects.toMatchObject({ status: 409 });
    await mutate({ ...body, quantity: 500, version: 1 }, actor, db);
    expect((await read(db)).materials[0]).toMatchObject({ manualCostVersion: 2, manualCost: { quantity: 500 } });
  });
  it('clears only the manual reference, preserves version history and refuses stale resurrection', async () => {
    await mutate(body, actor, db); const before = await untouched();
    const clear = { action: 'clear-manual-cost', materialId: 'box', version: 1, confirmed: true };
    await mutate(clear, actor, db); await mutate(clear, actor, db);
    expect((await read(db)).materials[0]).toMatchObject({ name: 'Caja', manualCost: null, manualCostVersion: 2 });
    await expect(mutate(body, actor, db)).rejects.toMatchObject({ status: 409 });
    await mutate({ ...body, version: 2 }, actor, db);
    expect((await read(db)).materials[0].manualCostVersion).toBe(3); expect(await untouched()).toEqual(before);
  });
  it('serializes two competing price edits instead of silently overwriting one', async () => {
    const outcomes = await Promise.allSettled([mutate(body, actor, db), mutate({ ...body, amountCents: 9000 }, actor, db)]);
    expect(outcomes.filter(o => o.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter(o => o.status === 'rejected')).toHaveLength(1);
    expect((await read(db)).materials[0].manualCostVersion).toBe(1);
  });
  it('rejects unconfirmed, unknown-material and malformed manual requests before writing', async () => {
    for (const patch of [{ confirmed: false }, { materialId: 'missing' }, { version: -1 }, { materialId: '../bad' }, { quantity: 0 }, { amountCents: 0.5 }, { date: '2100-01-01' }, { note: 'x'.repeat(201) }]) await expect(mutate({ ...body, ...patch }, actor, db)).rejects.toThrow();
    expect((await read(db)).materials[0].manualCost).toBeNull();
  });
});
