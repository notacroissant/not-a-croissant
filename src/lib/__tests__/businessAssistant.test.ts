import { describe, it, expect } from 'vitest';
import { accountingFacts, productionFacts, validateAssistantAnswer, validateAssistantRequest } from '../businessAssistant';
import { DEFAULT_ACCOUNTS, defaultLedgerConfig, type AccountingData } from '../accounting';
import type { KitchenData, KitchenOrder } from '../kitchen';
const accounting = (): AccountingData => ({ config: defaultLedgerConfig(), accounts: DEFAULT_ACCOUNTS, entries: [], bills: [], statements: [], issues: [], receivables: [], complete: true });
const input = { requestId: 'test', mode: 'query', question: 'Gastos', from: '2026-09-01', to: '2026-09-17' };
describe('assistant facts and proposals', () => {
  it('validates dates, bounds and modes before reading business data', () => {
    expect(validateAssistantRequest(input).question).toBe('Gastos');
    for (const patch of [{ question: '' }, { question: 'x'.repeat(2001) }, { mode: 'pay' }, { from: '2025-01-01' }, { from: '2026-10-01' }, { requestId: '../secret' }, { to: '2026-02-30' }]) expect(() => validateAssistantRequest({ ...input, ...patch })).toThrow();
  });
  it('warns about incomplete books and keeps paid expenses distinct from transfers', () => {
    const data = accounting(); data.complete = false;
    const expense = data.accounts.find(a => a.type === 'expense')!, bank = data.accounts.find(a => a.money)!;
    data.entries = [{ id: 'one', date: input.to, description: 'Cajas', kind: 'expense', origin: 'manual', createdAt: 1, createdBy: 'private@example.com', contact: 'PRIVATE CUSTOMER', receiptUrl: 'https://private.example/receipt', lines: [{ accountId: expense.id, debit: 3500, credit: 0 }, { accountId: bank.id, debit: 0, credit: 3500 }] }];
    const snapshot = accountingFacts(data, input.from, input.to);
    expect(snapshot.facts.find(f => f.id === 'expenses')?.value).toContain('35.00');
    expect(snapshot.warnings.join(' ')).toContain('incompleta');
    expect(snapshot.warnings.join(' ')).toContain('no se han importado');
    expect(JSON.stringify(snapshot)).not.toMatch(/PRIVATE CUSTOMER|private@example|private.example/);
  });
  it('never lets an answer cite nonexistent facts or propose writes in query mode', () => {
    expect(() => validateAssistantAnswer({ answer: 'Result', factIds: ['fake'], draft: null }, 'query', [], [])).toThrow();
    const draft = { description: 'Cajas', amountCents: 3500, date: null, categoryId: null };
    expect(() => validateAssistantAnswer({ answer: 'Draft', factIds: [], draft }, 'query', [], [])).toThrow();
    expect(validateAssistantAnswer({ answer: 'Draft', factIds: [], draft }, 'expense', [], []).draft).toEqual(draft);
    expect(() => validateAssistantAnswer({ answer: 'Draft', factIds: [], draft: { ...draft, amountCents: 3.5 } }, 'expense', [], [])).toThrow();
    expect(() => validateAssistantAnswer({ answer: 'Draft', factIds: [], draft: { ...draft, categoryId: 'invented' } }, 'expense', [], [])).toThrow();
  });
  const order = (id: string, stage: string, status: number, units: number | null) => ({ id, date: input.to, stage, status, lines: [{ productId: 'classic', name: 'Clásica', units, kind: 'bake', filled: false }] }) as KitchenOrder;
  const catalog = { complete: true, ingredients: [{ id: 'flour', name: 'Harina', baseUnit: 'g' as const }], links: [], recipes: [{ id: 'recipe', name: 'Masa', yieldUnits: 32, version: 1, lines: [{ ingredientId: 'flour', quantity: 1000, unit: 'g' as const, note: '' }] }] };
  it('plans only confirmed not-started units and scales the selected recipe exactly', () => {
    const data = { date: input.to, complete: true, orders: [order('a', 'queued', 0, 33), order('b', 'review', 0, 100), order('c', 'working', 1, 20), order('d', 'ready', 2, 10)] } as KitchenData;
    const facts = productionFacts(data, catalog, 'recipe', 'classic:bake').facts;
    expect(facts.find(f => f.id === 'batches')?.value).toBe('2 tandas × 32 piezas = 64 piezas; 33 necesarias por empezar; excedente 31.');
    expect(facts.find(f => f.id === 'ingredient-0')?.value).toBe('2000 g para esas tandas.');
    expect(facts.find(f => f.id === 'production-review')?.value).toBe('1');
    expect(productionFacts(data, catalog, 'recipe', '').facts.some(f => f.id === 'batches')).toBe(false);
    expect(productionFacts({ ...data, complete: false }, catalog, 'recipe', 'classic:bake').facts.some(f => f.id === 'batches')).toBe(false);
    expect(productionFacts({ ...data, orders: [order('a', 'queued', 0, null)] }, catalog, 'recipe', 'classic:bake').facts.some(f => f.id === 'batches')).toBe(false);
  });
});
