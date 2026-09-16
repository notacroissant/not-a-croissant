import type { BaseUnit } from './ingredientCosts';
export interface CostRecipeLine { ingredientId: string; quantity: number; unit: BaseUnit; note: string }
export interface CostRecipe { id: string; name: string; yieldUnits: number; lines: CostRecipeLine[]; version: number }
export function validateCostRecipe(raw: Record<string, unknown>): Omit<CostRecipe, 'id' | 'version'> {
  if (typeof raw.name !== 'string' || !raw.name.trim() || raw.name.trim().length > 100) throw new Error('Indica el nombre de la receta.');
  if (!Number.isInteger(raw.yieldUnits) || Number(raw.yieldUnits) < 1 || Number(raw.yieldUnits) > 100000) throw new Error('Indica cuántas piezas vendibles rinde la receta.');
  if (!Array.isArray(raw.lines) || !raw.lines.length || raw.lines.length > 100) throw new Error('Añade entre 1 y 100 líneas de ingredientes.');
  const lines = raw.lines.map(line => {
    if (!line || typeof line.ingredientId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(line.ingredientId) || typeof line.quantity !== 'number' || !Number.isFinite(line.quantity) || line.quantity <= 0 || line.quantity > 1000000 || !['g', 'ml', 'unit'].includes(line.unit) || (line.note !== undefined && typeof line.note !== 'string')) throw new Error('Revisa los ingredientes, cantidades y unidades de la receta.');
    return { ingredientId: line.ingredientId, quantity: line.quantity, unit: line.unit as BaseUnit, note: (line.note || '').trim().slice(0, 100) };
  });
  return { name: raw.name.trim(), yieldUnits: Number(raw.yieldUnits), lines };
}
