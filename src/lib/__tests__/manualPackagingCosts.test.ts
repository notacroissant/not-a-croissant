import { describe, expect, it } from 'vitest';
import { manualPackagingUnitCost, validateManualPackagingCost } from '../manualPackagingCost';
import { emptyPackaging, packagingMaterialCost, presentationCost, type PackagingMaterial, type PackagingPresentation } from '../packagingCosts';
import { blankInvoice } from '../purchaseInvoice';
import type { CostSource, IngredientLink } from '../ingredientCosts';
import type { CostRecipe } from '../costRecipes';
const manual = { quantity: 250, amountCents: 8000, date: '2026-01-01', note: 'Sin comprobante' };
const material: PackagingMaterial = { id: 'box', name: 'Caja', manualCost: manual, manualCostVersion: 1 };
const p: PackagingPresentation = { id: 'p', name: 'Docena', recipeId: 'r', pieces: 12, lines: [{ materialId: 'box', quantity: 1, per: 'presentation' }], version: 1 };
const recipe: CostRecipe = { id: 'r', name: 'Clásica', yieldUnits: 12, lines: [{ ingredientId: 'f', quantity: 1, unit: 'g', note: '' }], version: 1 };
const food: CostSource = { sourceType: 'bill', sourceId: 'food', invoice: { ...blankInvoice(), date: '2026-01-01', items: [{ description: 'Harina', quantity: 1, unit: 'bag', unitPriceCents: 576, amountCents: 576 }] } };
const ingredientLinks: IngredientLink[] = [{ id: 'food-link', sourceType: 'bill', sourceId: 'food', lineIndex: 0, ingredientId: 'f', content: 1, contentUnit: 'g', version: 1 }];
const ingredients = [{ id: 'f', name: 'Harina', baseUnit: 'g' as const }];
const link = { id: 'box-link', sourceType: 'bill' as const, sourceId: 'boxes', lineIndex: 0, materialId: 'box', unitsPerPurchaseUnit: 250, version: 1 };
const invoice: CostSource = { sourceType: 'bill', sourceId: 'boxes', invoice: { ...blankInvoice(), date: '2025-12-01', items: [{ description: 'Cajas', quantity: 1, unit: 'pack', unitPriceCents: 10000, amountCents: 10000 }] } };

describe('manual packaging references without fake invoices', () => {
  it('derives an unrounded unit cost from total money and total material units', () => {
    expect(manualPackagingUnitCost(manual).centsPerUnit).toBe(32);
    expect(manualPackagingUnitCost({ ...manual, quantity: 1000, amountCents: 3457 }).centsPerUnit).toBe(3.457);
    expect(validateManualPackagingCost({ ...manual, note: '  paid total  ', source: 'invoice' })).toEqual({ ...manual, note: 'paid total' });
  });
  it.each([0, -1, 1.5, 1000001, NaN, Infinity, '250', true])('rejects invalid quantity %s', quantity => {
    expect(() => validateManualPackagingCost({ ...manual, quantity })).toThrow();
  });
  it.each([0, -1, 0.32, 1000000001, NaN, Infinity, '8000', true])('rejects invalid total %s', amountCents => {
    expect(() => validateManualPackagingCost({ ...manual, amountCents })).toThrow();
  });
  it('rejects invalid dates, future dates, invalid notes and malformed records', () => {
    for (const date of ['', '2026-02-30', '2100-01-01']) expect(() => validateManualPackagingCost({ ...manual, date })).toThrow();
    for (const note of [false, {}, 'x'.repeat(201)]) expect(() => validateManualPackagingCost({ ...manual, note })).toThrow();
    for (const raw of [null, [], false, '8000']) expect(() => validateManualPackagingCost(raw)).toThrow();
  });
  it('preserves provenance and never invents an invoice source', () => {
    expect(packagingMaterialCost(material, [], [])).toMatchObject({ source: 'manual', purchases: [], centsPerUnit: 32, date: manual.date });
    expect(packagingMaterialCost({ id: 'old', name: 'Existing material' }, [], [])).toBeNull();
    expect(packagingMaterialCost({ ...material, manualCost: { ...manual, quantity: 0 } }, [], [])).toBeNull();
  });
  it('uses a real linked invoice instead of adding or averaging the manual reference', () => {
    const price = packagingMaterialCost(material, [link], [invoice]);
    expect(price).toMatchObject({ source: 'invoice', centsPerUnit: 40, date: '2025-12-01' });
    expect(price?.purchases).toHaveLength(1);
    expect(packagingMaterialCost(material, [{ ...link, materialId: null }], [invoice])?.source).toBe('manual');
    expect(packagingMaterialCost(material, [link], [])?.source).toBe('manual');
  });
  it('combines manual packaging with invoice-backed food costs by presentation, piece and dozen', () => {
    const catalog = { ...emptyPackaging(), materials: [material], presentations: [p] };
    const cost = presentationCost(p, catalog, [recipe], ingredients, ingredientLinks, [food], true);
    expect(cost).toMatchObject({ complete: true, foodCents: 576, packagingCents: 32, totalCents: 608, dozenCents: 608 });
    expect(cost.unitCents).toBeCloseTo(608 / 12, 12);
    expect(cost.lines[0].price?.source).toBe('manual');
    const perPiece = presentationCost({ ...p, lines: [{ materialId: 'box', quantity: 1, per: 'piece' }] }, catalog, [recipe], ingredients, ingredientLinks, [food], true);
    expect(perPiece.packagingCents).toBe(384);
    expect(presentationCost(p, catalog, [recipe], ingredients, ingredientLinks, [food], false).totalCents).toBeNull();
    expect(presentationCost(p, { ...catalog, complete: false }, [recipe], ingredients, ingredientLinks, [food], true).totalCents).toBeNull();
    expect(presentationCost(p, { ...catalog, materials: [{ ...material, manualCost: null }] }, [recipe], ingredients, ingredientLinks, [food], true).packagingCents).toBeNull();
  });
});
