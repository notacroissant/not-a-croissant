import { describe, expect, it } from 'vitest';
import { validateCostRecipe } from '../costRecipes';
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
