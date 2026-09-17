import { ingredientHistory, latestIngredientCost, type BaseUnit, type Ingredient, type IngredientLink, type CostSource } from './ingredientCosts';
export interface CostRecipeLine { ingredientId: string; quantity: number; unit: BaseUnit; note: string; conversion?: { baseUnit: BaseUnit; recipeUnitsPerBaseUnit: number } }
export interface CostRecipe { id: string; name: string; yieldUnits: number; lines: CostRecipeLine[]; version: number }
export function validateCostRecipe(raw: Record<string, unknown>): Omit<CostRecipe, 'id' | 'version'> {
  if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.trim().length > 100) throw new Error('Indica el nombre de la receta.');
  if (!Number.isInteger(raw.yieldUnits) || Number(raw.yieldUnits) < 1 || Number(raw.yieldUnits) > 100000) throw new Error('Indica cuántas piezas vendibles rinde la receta.');
  if (!Array.isArray(raw.lines) || !raw.lines.length || raw.lines.length > 100) throw new Error('Añade entre 1 y 100 líneas de ingredientes.');
  const lines = raw.lines.map(line => {
    if (!line || typeof line.ingredientId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(line.ingredientId) || typeof line.quantity !== 'number' || !Number.isFinite(line.quantity) || line.quantity <= 0 || line.quantity > 1000000 || !['g', 'ml', 'unit'].includes(line.unit) || (line.note !== undefined && typeof line.note !== 'string')) throw new Error('Revisa los ingredientes, cantidades y unidades de la receta.');
    const conversion = line.conversion;
    if (conversion !== undefined && (!conversion || !['g', 'ml', 'unit'].includes(conversion.baseUnit) || conversion.baseUnit === line.unit || typeof conversion.recipeUnitsPerBaseUnit !== 'number' || !Number.isFinite(conversion.recipeUnitsPerBaseUnit) || conversion.recipeUnitsPerBaseUnit < 0.000001 || conversion.recipeUnitsPerBaseUnit > 1000000)) throw new Error('Revisa la equivalencia entre la medida de compra y la receta.');
    return { ingredientId: line.ingredientId, quantity: line.quantity, unit: line.unit as BaseUnit, note: (line.note || '').trim().slice(0, 100), ...(conversion ? { conversion: { baseUnit: conversion.baseUnit as BaseUnit, recipeUnitsPerBaseUnit: conversion.recipeUnitsPerBaseUnit } } : {}) };
  });
  return { name: raw.name.trim(), yieldUnits: Number(raw.yieldUnits), lines };
}

/** Ingredient-only cost. Never presents a known subtotal as a complete recipe. */
export function recipeCost(recipe: CostRecipe, ingredients: Ingredient[], links: IngredientLink[], sources: CostSource[], sourcesComplete: boolean) {
  const usedIds = new Set(recipe.lines.map(l => l.ingredientId));
  const prices = new Map(ingredients.filter(i => usedIds.has(i.id)).map(i => [i.id, latestIngredientCost(ingredientHistory(i, links, sources))]));
  const lines = recipe.lines.map(line => {
    const ingredient = ingredients.find(i => i.id === line.ingredientId), price = prices.get(line.ingredientId);
    let issue: string | null = null, quantity = line.quantity;
    if (!ingredient) issue = 'Ingrediente no disponible.';
    else if (!Number.isFinite(quantity) || quantity <= 0) issue = 'Revisa la cantidad de la receta.';
    else if (line.unit !== ingredient.baseUnit) {
      const conversion = line.conversion;
      if (!conversion || conversion.baseUnit !== ingredient.baseUnit || !Number.isFinite(conversion.recipeUnitsPerBaseUnit) || conversion.recipeUnitsPerBaseUnit < 0.000001 || conversion.recipeUnitsPerBaseUnit > 1000000) issue = `Falta equivalencia de ${ingredient.baseUnit} a ${line.unit}. Edítala en la receta.`;
      else quantity /= conversion.recipeUnitsPerBaseUnit;
    }
    if (!issue && !price) issue = 'Falta una compra válida vinculada con precio y contenido.';
    const rawCost = !issue && price ? quantity * price.centsPerBase : null;
    if (rawCost !== null && (!Number.isFinite(rawCost) || rawCost > Number.MAX_SAFE_INTEGER / 12)) issue = 'Revisa las cantidades y la equivalencia.';
    return { line, name: ingredient?.name || 'Ingrediente no disponible', price: price || null, issue, costCents: issue ? null : rawCost };
  });
  const knownCents = lines.reduce((sum, line) => sum + (line.costCents ?? 0), 0);
  const validYield = Number.isSafeInteger(recipe.yieldUnits) && recipe.yieldUnits > 0;
  const complete = sourcesComplete && validYield && lines.length > 0 && lines.every(l => !l.issue) && Number.isFinite(knownCents) && knownCents <= Number.MAX_SAFE_INTEGER / 12;
  // Preserve fractional cents until formatting, including before multiplying by 12.
  return { lines, complete, validYield, knownCents, batchCents: complete ? knownCents : null, unitCents: complete ? knownCents / recipe.yieldUnits : null, dozenCents: complete ? knownCents / recipe.yieldUnits * 12 : null };
}
