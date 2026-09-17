import { describe, expect, it } from 'vitest';
import { recipeCost, validateCostRecipe, type CostRecipe } from '../costRecipes';
import { purchaseCostsComplete, type CostSource, type Ingredient, type IngredientLink } from '../ingredientCosts';
import { blankInvoice } from '../purchaseInvoice';
const recipe = () => ({ name: 'Test batch', yieldUnits: 32, lines: [{ ingredientId: 'butter', quantity: 120, unit: 'g', note: 'Dough' }, { ingredientId: 'butter', quantity: 350, unit: 'g', note: 'Lamination' }, { ingredientId: 'milk', quantity: 450, unit: 'g', note: '' }] });
describe('recipe quantities and yields', () => {
  it('preserves separate uses of one ingredient and grams without converting to volume', () => {
    expect(validateCostRecipe(recipe())).toEqual(recipe());
  });
  it.each([0, -1, 1.5, NaN, Infinity, 100001])('rejects invalid yield %s', yieldUnits => { expect(() => validateCostRecipe({ ...recipe(), yieldUnits })).toThrow(); });
  it.each([0, -1, NaN, Infinity])('rejects invalid quantity %s', quantity => { expect(() => validateCostRecipe({ ...recipe(), lines: [{ ...recipe().lines[0], quantity }] })).toThrow(); });
  it('rejects unknown units, invalid IDs and empty recipes', () => {
    expect(() => validateCostRecipe({ ...recipe(), lines: [] })).toThrow();
    expect(() => validateCostRecipe({ ...recipe(), lines: [{ ...recipe().lines[0], unit: 'lb' }] })).toThrow();
    expect(() => validateCostRecipe({ ...recipe(), lines: [{ ...recipe().lines[0], ingredientId: '../secret' }] })).toThrow();
  });
});

const ingredients: Ingredient[] = [{ id: 'butter', name: 'Mantequilla', baseUnit: 'g' }, { id: 'milk', name: 'Leche', baseUnit: 'ml' }];
const links: IngredientLink[] = [{ id: 'butter-link', sourceType: 'bill', sourceId: 'invoice', lineIndex: 0, ingredientId: 'butter', content: 1000, contentUnit: 'g', version: 1 }, { id: 'milk-link', sourceType: 'bill', sourceId: 'invoice', lineIndex: 1, ingredientId: 'milk', content: 1000, contentUnit: 'ml', version: 1 }];
const sources: CostSource[] = [{ sourceType: 'bill', sourceId: 'invoice', invoice: { ...blankInvoice(), date: '2026-09-17', items: [{ description: 'Butter', quantity: 1, unit: 'pack', unitPriceCents: 1001, amountCents: 1001 }, { description: 'Milk', quantity: 1, unit: 'bottle', unitPriceCents: 200, amountCents: 200 }] } }];
const saved = (): CostRecipe => ({ ...recipe(), id: 'recipe', version: 1, lines: recipe().lines.map(l => ({ ...l, unit: 'g' as const, ...(l.ingredientId === 'milk' ? { conversion: { baseUnit: 'ml' as const, recipeUnitsPerBaseUnit: 1.03 } } : {}) })) });
describe('recipe ingredient totals', () => {
  it('costs both butter uses and computes batch, piece and dozen without intermediate rounding', () => {
    const result = recipeCost(saved(), ingredients, links, sources, true);
    const expected = 470 * 1.001 + 450 / 1.03 * 0.2;
    expect(result.complete).toBe(true);
    expect(result.batchCents).toBeCloseTo(expected, 9);
    expect(result.unitCents).toBeCloseTo(expected / 32, 9);
    expect(result.dozenCents).toBeCloseTo(expected / 32 * 12, 9);
    expect(recipeCost({ ...saved(), yieldUnits: 16 }, ingredients, links, sources, true).unitCents).toBeCloseTo(expected / 16, 9);
  });
  it('never guesses volume/weight or egg equivalences', () => {
    const oldRecipe = { ...recipe(), id: 'recipe', version: 1 } as CostRecipe;
    const result = recipeCost(oldRecipe, ingredients, links, sources, true);
    expect(result.batchCents).toBeNull(); expect(result.unitCents).toBeNull(); expect(result.dozenCents).toBeNull();
    expect(result.knownCents).toBeCloseTo(470.47);
    expect(result.lines[2].issue).toContain('equivalencia');
    const eggs: Ingredient[] = [{ id: 'egg', name: 'Huevo', baseUnit: 'unit' }];
    const eggLink: IngredientLink[] = [{ ...links[0], ingredientId: 'egg', content: 60, contentUnit: 'unit' }];
    const eggRecipe: CostRecipe = { ...saved(), lines: [{ ingredientId: 'egg', quantity: 120, unit: 'g', note: '', conversion: { baseUnit: 'unit', recipeUnitsPerBaseUnit: 50 } }] };
    expect(recipeCost(eggRecipe, eggs, eggLink, sources, true).batchCents).toBeCloseTo(1001 / 60 * 2.4);
  });
  it('reports missing prices and missing ingredients instead of using zero', () => {
    expect(recipeCost(saved(), ingredients, [], sources, true).batchCents).toBeNull();
    expect(recipeCost(saved(), [], links, sources, true).lines[0].issue).toContain('no disponible');
    expect(recipeCost(saved(), ingredients, links, [], true).complete).toBe(false);
  });
  it('keeps accounting sync independent but blocks genuinely truncated purchase reads', () => {
    expect(purchaseCostsComplete({ complete: false, purchaseSourcesComplete: true })).toBe(true);
    expect(purchaseCostsComplete({ complete: true, purchaseSourcesComplete: false })).toBe(false);
    expect(purchaseCostsComplete({ complete: false })).toBe(false);
    expect(recipeCost(saved(), ingredients, links, sources, false).batchCents).toBeNull();
    expect(recipeCost({ ...saved(), yieldUnits: 0 }, ingredients, links, sources, true).batchCents).toBeNull();
    expect(recipeCost({ ...saved(), lines: [] }, ingredients, links, sources, true).batchCents).toBeNull();
  });
  it('uses the latest linked invoice date, averaging same-day prices by purchased content', () => {
    const moreSources: CostSource[] = [...sources, { ...sources[0], sourceId: 'second', invoice: { ...sources[0].invoice, items: [{ ...sources[0].invoice.items[0], quantity: 2, unitPriceCents: 2000, amountCents: 4000 }] } }, { ...sources[0], sourceId: 'old', invoice: { ...sources[0].invoice, date: '2025-01-01', items: [{ ...sources[0].invoice.items[0], quantity: 1, unitPriceCents: 999999, amountCents: 999999 }] } }];
    const moreLinks = [...links, { ...links[0], id: 'second', sourceId: 'second' }, { ...links[0], id: 'old', sourceId: 'old' }];
    const result = recipeCost({ ...saved(), lines: saved().lines.slice(0, 2) }, ingredients, moreLinks, moreSources, true);
    expect(result.batchCents).toBeCloseTo(470 * (1001 + 4000) / 3000);
  });
  it('persists only explicit valid conversion factors and rejects stale units', () => {
    expect(validateCostRecipe({ ...saved() }).lines[2].conversion).toEqual({ baseUnit: 'ml', recipeUnitsPerBaseUnit: 1.03 });
    for (const factor of [0, -1, NaN, Infinity, 1e8]) expect(() => validateCostRecipe({ ...saved(), lines: [{ ...saved().lines[2], conversion: { baseUnit: 'ml', recipeUnitsPerBaseUnit: factor } }] })).toThrow('equivalencia');
    const stale = saved(); stale.lines[2].conversion!.baseUnit = 'unit';
    expect(recipeCost(stale, ingredients, links, sources, true).batchCents).toBeNull();
  });
});
