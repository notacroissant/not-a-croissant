import 'server-only';
import { createHash } from 'node:crypto';
import { adminDb } from './firebase/admin';
import { auditLog } from './audit';
import { packagingPurchaseCost, validatePackagingPresentation, type PackagingData, type PackagingLink, type PackagingMaterial, type PackagingPresentation } from './packagingCosts';
import { validateManualPackagingCost, type ManualPackagingCost } from './manualPackagingCost';
import type { PurchaseInvoice } from './purchaseInvoice';
export class PackagingError extends Error { constructor(message: string, public status = 400) { super(message); } }
const validId = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const version = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 0;
export async function packagingData(db = adminDb()): Promise<PackagingData> {
  const [materials, links, presentations] = await Promise.all([
    db.collection('costPackagingMaterials').limit(1001).get(), db.collection('costPackagingLinks').limit(10001).get(), db.collection('costPackagingPresentations').limit(201).get(),
  ]);
  return {
    materials: materials.docs.slice(0, 1000).map(d => ({ id: d.id, name: d.data().name, manualCost: d.data().manualCost ?? null, manualCostVersion: d.data().manualCostVersion ?? 0 } as PackagingMaterial)).sort((a, b) => a.name.localeCompare(b.name)),
    links: links.docs.slice(0, 10000).map(d => ({ ...d.data(), id: d.id } as PackagingLink)),
    presentations: presentations.docs.slice(0, 200).map(d => ({ ...d.data(), id: d.id } as PackagingPresentation)),
    complete: materials.size <= 1000 && links.size <= 10000 && presentations.size <= 200,
  };
}
export async function mutatePackaging(body: Record<string, unknown>, actor: { uid: string; email?: string }, db = adminDb()) {
  const audit = (summary: string) => auditLog({ action: 'accounting.change', actor: { uid: actor.uid, email: actor.email || actor.uid }, summary });
  if (body.action === 'manual-cost' || body.action === 'clear-manual-cost') {
    if (!validId(body.materialId) || !version(body.version) || Number(body.version) >= Number.MAX_SAFE_INTEGER) throw new PackagingError('Material o versión de costo manual inválidos.');
    if (body.confirmed !== true) throw new PackagingError('Confirma que este costo es manual y no registra un gasto contable.');
    const clearing = body.action === 'clear-manual-cost';
    let cost: ManualPackagingCost | null = null;
    if (!clearing) { try { cost = validateManualPackagingCost(body); } catch (e) { throw new PackagingError((e as Error).message); } }
    const changed = await db.runTransaction(async tx => {
      const ref = db.doc(`costPackagingMaterials/${body.materialId}`), snapshot = await tx.get(ref);
      if (!snapshot.exists) throw new PackagingError('El material ya no está disponible. Actualiza packaging.', 409);
      const old = snapshot.data()!, previous = old.manualCost;
      // Compare values, not map key order: Firestore may reorder object fields.
      if ((!previous && !cost) || (previous && cost && previous.quantity === cost.quantity && previous.amountCents === cost.amountCents && previous.date === cost.date && previous.note === cost.note)) return false;
      if ((old.manualCostVersion ?? 0) !== body.version) throw new PackagingError('El costo manual cambió. Actualiza packaging antes de editarlo.', 409);
      // Only the costing material is written. No accounting collection is touched.
      tx.update(ref, { manualCost: cost, manualCostVersion: Number(body.version) + 1, manualCostUpdatedAt: Date.now(), manualCostUpdatedBy: actor.uid });
      return true;
    });
    if (changed) await audit(clearing ? 'Quitó un costo manual de packaging, sin modificar gastos contables' : 'Guardó un costo manual de packaging sin factura, solo para cálculo de costos');
    return { id: body.materialId };
  }
  if (body.action === 'material') {
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 100) throw new PackagingError('Indica el nombre del material de packaging.');
    const name = body.name.trim().replace(/\s+/g, ' '), id = hash(name.normalize('NFKC').toLowerCase());
    await db.runTransaction(async tx => {
      const ref = db.doc(`costPackagingMaterials/${id}`), old = await tx.get(ref);
      if (!old.exists) tx.create(ref, { name, createdAt: Date.now(), createdBy: actor.uid });
    });
    await audit('Creó un material de packaging para cálculo de costos'); return { id };
  }
  if (body.action === 'presentation') {
    if (!validId(body.id) || !version(body.version)) throw new PackagingError('Identificador o versión de presentación inválidos.');
    let p; try { p = validatePackagingPresentation(body); } catch (e) { throw new PackagingError((e as Error).message); }
    await db.runTransaction(async tx => {
      const ref = db.doc(`costPackagingPresentations/${body.id}`);
      const [old, recipe, ...materials] = await tx.getAll(ref, db.doc(`costRecipes/${p.recipeId}`), ...p.lines.map(l => db.doc(`costPackagingMaterials/${l.materialId}`)));
      if (!recipe.exists || materials.some(m => !m.exists)) throw new PackagingError('La receta o un material ya no están disponibles. Actualiza la lista.', 409);
      const previous = old.data();
      if (previous && JSON.stringify([previous.name, previous.recipeId, previous.pieces, previous.lines]) === JSON.stringify([p.name, p.recipeId, p.pieces, p.lines])) return;
      if ((previous?.version || 0) !== body.version) throw new PackagingError('La presentación cambió. Actualiza antes de editarla.', 409);
      tx.set(ref, { ...p, version: (previous?.version || 0) + 1, updatedAt: Date.now(), updatedBy: actor.uid });
    });
    await audit('Guardó una presentación y su consumo de packaging'); return { id: body.id };
  }
  if (body.action !== 'link' || !['entry', 'bill'].includes(String(body.sourceType)) || !validId(body.sourceId) || !Number.isSafeInteger(body.lineIndex) || Number(body.lineIndex) < 0 || Number(body.lineIndex) >= 150 || !version(body.version) || (body.materialId !== null && !validId(body.materialId))) throw new PackagingError('Vínculo de packaging inválido.');
  const id = hash(JSON.stringify([body.sourceType, body.sourceId, body.lineIndex]));
  await db.runTransaction(async tx => {
    const ref = db.doc(`costPackagingLinks/${id}`);
    const [oldSnap, sourceSnap, ingredientLink, ...materialSnaps] = await tx.getAll(ref,
      db.doc(`${body.sourceType === 'entry' ? 'accountingEntries' : 'accountingBills'}/${body.sourceId}`),
      db.doc(`costIngredientLinks/${id}`), ...(body.materialId ? [db.doc(`costPackagingMaterials/${body.materialId}`)] : []));
    const old = oldSnap.data(), source = sourceSnap.data();
    if (body.materialId !== null) {
      if (ingredientLink.data()?.ingredientId) throw new PackagingError('Esta línea ya está vinculada a un ingrediente. Quita ese vínculo antes de usarla como packaging.', 409);
      const active = source && (body.sourceType === 'entry' ? source.kind === 'expense' && source.origin === 'manual' && !source.reversedBy && !source.reversalOf : source.direction === 'payable' && !source.cancelledAt);
      if (!active || !source.invoice || !materialSnaps[0]?.exists) throw new PackagingError('La factura registrada o el material no están disponibles.', 409);
      try { packagingPurchaseCost(source.invoice as PurchaseInvoice, Number(body.lineIndex), body.unitsPerPurchaseUnit as number); } catch (e) { throw new PackagingError((e as Error).message); }
    }
    if (old && old.materialId === body.materialId && (body.materialId === null || old.unitsPerPurchaseUnit === body.unitsPerPurchaseUnit)) return;
    if ((old?.version || 0) !== body.version) throw new PackagingError('El vínculo cambió. Actualiza antes de guardarlo.', 409);
    tx.set(ref, { sourceType: body.sourceType, sourceId: body.sourceId, lineIndex: body.lineIndex, materialId: body.materialId, unitsPerPurchaseUnit: body.materialId ? body.unitsPerPurchaseUnit : 0, version: (old?.version || 0) + 1, updatedAt: Date.now(), updatedBy: actor.uid });
  });
  await audit(body.materialId ? 'Vinculó una compra con un material de packaging' : 'Quitó el vínculo de packaging de una compra'); return { id };
}
