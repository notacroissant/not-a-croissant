import { describe, expect, it } from 'vitest';
import { assistantCalendar, resolveProductionSelection, validateAssistantPlan, type AssistantPlan } from '../businessAssistantChat';
import { validateAssistantRequest } from '../businessAssistant';
const plan: AssistantPlan = { mode: 'production', from: '2026-09-18', to: '2026-09-18', needsBatches: true, recipeName: 'Medialuna clásica', productName: 'Clásicas', clarification: null };
describe('conversational task selection', () => {
  it('accepts natural messages without dates/selectors but only valid parent references', () => {
    expect(validateAssistantRequest({ mode: 'auto', requestId: 'test', question: '¿Mañana?' }).mode).toBe('auto');
    expect(() => validateAssistantRequest({ mode: 'auto', requestId: 'test', question: '¿Mañana?', parentId: '../other-user' })).toThrow();
  });
  it('anchors weeks to Monday and correctly crosses months and leap days', () => {
    const calendar = assistantCalendar('2026-09-17');
    expect(calendar.lastWeek).toEqual({ from: '2026-09-07', to: '2026-09-13' });
    expect(calendar.thisWeek).toEqual({ from: '2026-09-14', to: '2026-09-17' });
    expect(assistantCalendar('2024-03-01').lastMonth).toEqual({ from: '2024-02-01', to: '2024-02-29' });
    expect(assistantCalendar('2026-01-01').lastMonth).toEqual({ from: '2025-12-01', to: '2025-12-31' });
  });
  it('rejects unsupported actions, arbitrary date ranges and unclear planner output', () => {
    for (const patch of [{ mode: 'pay' }, { from: '2026-09-17' }, { to: '2026-02-30' }, { needsBatches: 'true' }, { mode: 'clarify', clarification: null }]) expect(() => validateAssistantPlan({ ...plan, ...patch })).toThrow();
    expect(validateAssistantPlan(plan)).toEqual(plan);
  });
  it('never guesses recipe mappings and asks when choices are missing or ambiguous', () => {
    const recipes = [{ id: 'r', name: 'Medialuna clásica', yieldUnits: 32 }], products = [{ id: 'p:bake', name: 'Clásicas' }];
    expect(resolveProductionSelection(plan, recipes, products)).toEqual({ recipeId: 'r', productId: 'p:bake', clarification: null });
    expect(resolveProductionSelection({ ...plan, recipeName: '' }, recipes, products).clarification).toContain('¿Qué producto y receta');
    expect(resolveProductionSelection(plan, recipes, [...products, { id: 'other', name: 'Clásicas' }]).clarification).not.toBeNull();
    expect(resolveProductionSelection({ ...plan, needsBatches: false }, recipes, products)).toEqual({ recipeId: '', productId: '', clarification: null });
  });
});
