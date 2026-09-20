import { ingredientCost, type CostSource, type Ingredient, type IngredientLink } from './ingredientCosts';
import { recipeCost, type CostRecipe } from './costRecipes';
import type { PurchaseInvoice } from './purchaseInvoice';
import { manualPackagingUnitCost, type ManualPackagingCost } from './manualPackagingCost';

export interface PackagingMaterial { id: string; name: string; manualCost?: ManualPackagingCost | null; manualCostVersion?: number }
export interface PackagingLink {
  id: string; sourceType: 'entry' | 'bill'; sourceId: string; lineIndex: number;
  materialId: string | null; unitsPerPurchaseUnit: number; version: number;
}
export interface PackagingUse { materialId: string; quantity: number; per: 'presentation' | 'piece' }
export interface PackagingPresentation {
  id: string; name: string; recipeId: string; pieces: number; lines: PackagingUse[]; version: number;
}
export interface PackagingData {
  materials: PackagingMaterial[]; links: PackagingLink[]; presentations: PackagingPresentation[]; complete: boolean;
}
export const emptyPackaging = (): PackagingData => ({ materials: [], links: [], presentations: [], complete: true });
const validId = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v);
export function validatePackagingPresentation(raw: Record<string, unknown>): Omit<PackagingPresentation, 'id' | 'version'> {
  if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.trim().length > 100 || !validId(raw.recipeId)) throw new Error('Indica el nombre de la presentación y selecciona una receta guardada.');
  if (!Number.isSafeInteger(raw.pieces) || Number(raw.pieces) < 1 || Number(raw.pieces) > 1000) throw new Error('Indica entre 1 y 1000 medialunas por presentación.');
  if (!Array.isArray(raw.lines) || !raw.lines.length || raw.lines.length > 50) throw new Error('Añade entre 1 y 50 materiales de packaging.');
  const lines: PackagingUse[] = raw.lines.map(line => {
    if (!line || !validId(line.materialId) || typeof line.quantity !== 'number' || !Number.isFinite(line.quantity) || line.quantity < .000001 || line.quantity > 1000000 || !['presentation', 'piece'].includes(line.per)) throw new Error('Revisa los materiales, cantidades y cómo se consumen.');
    return { materialId: line.materialId, quantity: line.quantity, per: line.per };
  });
  if (new Set(lines.map(l => l.materialId)).size !== lines.length) throw new Error('Incluye cada material una sola vez y ajusta su cantidad.');
  return { name: raw.name.trim(), recipeId: raw.recipeId, pieces: Number(raw.pieces), lines };
}
export function packagingPurchaseCost(invoice: PurchaseInvoice, lineIndex: number, unitsPerPurchaseUnit: number) {
  if (!Number.isSafeInteger(unitsPerPurchaseUnit) || unitsPerPurchaseUnit < 1 || unitsPerPurchaseUnit > 1000000) throw new Error('Indica cuántas cajas, stickers o bolsas contiene cada unidad comprada (1 a 1000000).');
  // Reuse the reviewed invoice-line amount, not a prematurely rounded unit price.
  const cost = ingredientCost(invoice, lineIndex, unitsPerPurchaseUnit, 'unit', 'unit');
  return { centsPerUnit: cost.centsPerBase, units: cost.totalBase, amountCents: cost.amountCents };
}
export function packagingHistory(materialId: string, links: PackagingLink[], sources: CostSource[]) {
  const byId = new Map(sources.map(s => [s.sourceType + ':' + s.sourceId, s]));
  return links.flatMap(link => {
    if (link.materialId !== materialId) return [];
    const source = byId.get(link.sourceType + ':' + link.sourceId); if (!source) return [];
    try { return [{ link, source, ...packagingPurchaseCost(source.invoice, link.lineIndex, link.unitsPerPurchaseUnit) }]; } catch { return []; }
  }).sort((a, b) => b.source.invoice.date.localeCompare(a.source.invoice.date) || a.link.id.localeCompare(b.link.id));
}
export function latestPackagingCost(history: ReturnType<typeof packagingHistory>) {
  if (!history.length) return null;
  const date = history[0].source.invoice.date, purchases = history.filter(h => h.source.invoice.date === date);
  const units = purchases.reduce((sum, h) => sum + h.units, 0);
  return { date, purchases, centsPerUnit: purchases.reduce((sum, h) => sum + h.amountCents, 0) / units };
}
/** Prefer real linked purchases. The manual reference is a fallback, never a
 * synthetic invoice or an extra purchase in the weighted average. */
export function packagingMaterialCost(material: PackagingMaterial, links: PackagingLink[], sources: CostSource[]) {
  const price = latestPackagingCost(packagingHistory(material.id, links, sources));
  if (price) return { ...price, source: 'invoice' as const };
  if (!material.manualCost) return null;
  try {
    const manual = manualPackagingUnitCost(material.manualCost);
    return { date: manual.cost.date, purchases: [] as ReturnType<typeof packagingHistory>, centsPerUnit: manual.centsPerUnit, source: 'manual' as const };
  } catch { return null; }
}
/** Direct cost by selling presentation; does not post a second expense or set retail prices. */
export function presentationCost(p: PackagingPresentation, catalog: PackagingData, recipes: CostRecipe[], ingredients: Ingredient[], ingredientLinks: IngredientLink[], sources: CostSource[], sourcesComplete: boolean) {
  const recipe = recipes.find(r => r.id === p.recipeId);
  const food = recipe ? recipeCost(recipe, ingredients, ingredientLinks, sources, sourcesComplete) : null;
  const validPieces = Number.isSafeInteger(p.pieces) && p.pieces > 0 && p.pieces <= 1000;
  const lines = p.lines.map(line => {
    const material = catalog.materials.find(m => m.id === line.materialId);
    const price = material ? packagingMaterialCost(material, catalog.links, sources) : null;
    const validUse = validPieces && Number.isFinite(line.quantity) && line.quantity >= .000001 && line.quantity <= 1000000 && ['presentation', 'piece'].includes(line.per);
    const costCents = validUse && price ? price.centsPerUnit * line.quantity * (line.per === 'piece' ? p.pieces : 1) : null;
    const issue = !material ? 'Material no disponible.' : !validUse ? 'Revisa el consumo del material.' : !price ? 'Falta vincular una compra válida o añadir un costo manual a este material.' : null;
    return { line, name: material?.name || 'Material no disponible', price, costCents, issue };
  });
  const knownPackagingCents = lines.reduce((sum, l) => sum + (l.costCents ?? 0), 0);
  const packagingComplete = sourcesComplete && catalog.complete && validPieces && lines.length > 0 && lines.every(l => !l.issue) && Number.isFinite(knownPackagingCents) && knownPackagingCents <= Number.MAX_SAFE_INTEGER / 12;
  const foodCents = validPieces && food?.unitCents !== null && food?.unitCents !== undefined ? food.unitCents * p.pieces : null;
  const packagingCents = packagingComplete ? knownPackagingCents : null;
  const complete = foodCents !== null && packagingCents !== null;
  const totalCents = complete ? foodCents + packagingCents : null;
  // Keep fractional cents until display; a dozen is prorated for this presentation.
  return { lines, food, complete, foodCents, packagingCents, knownPackagingCents, totalCents, unitCents: totalCents === null ? null : totalCents / p.pieces, dozenCents: totalCents === null ? null : totalCents / p.pieces * 12 };
}
