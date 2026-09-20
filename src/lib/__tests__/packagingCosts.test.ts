import { describe, expect, it } from 'vitest';
import { blankInvoice } from '../purchaseInvoice';
import { invoiceCostSources, type CostSource } from '../ingredientCosts';
import { emptyPackaging, packagingPurchaseCost, packagingHistory, latestPackagingCost, presentationCost, validatePackagingPresentation } from '../packagingCosts';
const invoice = (amount: number, quantity = 1) => ({ ...blankInvoice(), supplier: 'Test', date: '2026-09-01', totalCents: amount, items: [{ description: 'Material', quantity, unit: 'pack', unitPriceCents: amount, amountCents: amount }] });
const sources: CostSource[] = [
  { sourceType: 'bill', sourceId: 'boxes', invoice: invoice(8000) },
  { sourceType: 'bill', sourceId: 'stickers', invoice: invoice(4000) },
  { sourceType: 'bill', sourceId: 'food', invoice: invoice(576) },
];
const catalog = { ...emptyPackaging(), materials: [{ id: 'box', name: 'Caja' }, { id: 'sticker', name: 'Sticker' }], links: [
  { id: 'box-link', sourceType: 'bill' as const, sourceId: 'boxes', lineIndex: 0, materialId: 'box', unitsPerPurchaseUnit: 250, version: 1 },
  { id: 'sticker-link', sourceType: 'bill' as const, sourceId: 'stickers', lineIndex: 0, materialId: 'sticker', unitsPerPurchaseUnit: 1000, version: 1 },
] };
const recipe = { id: 'r', name: 'Clásica', yieldUnits: 12, version: 1, lines: [{ ingredientId: 'flour', quantity: 1, unit: 'g' as const, note: '' }] };
const ingredients = [{ id: 'flour', name: 'Harina', baseUnit: 'g' as const }];
const foodLinks = [{ id: 'food-link', sourceType: 'bill' as const, sourceId: 'food', lineIndex: 0, ingredientId: 'flour', content: 1, contentUnit: 'g' as const, version: 1 }];
const presentation = { id: 'p', name: 'Caja docena', recipeId: 'r', pieces: 12, version: 1, lines: [
  { materialId: 'box', quantity: 1, per: 'presentation' as const }, { materialId: 'sticker', quantity: 1, per: 'presentation' as const },
] };
const calculate = (p = presentation, data = catalog, purchases = sources, complete = true) => presentationCost(p, data, [recipe], ingredients, foodLinks, purchases, complete);
describe('packaging costs by presentation', () => {
  it('prices 250 boxes from an $80 pack and equivalent individual invoice quantities', () => {
    expect(packagingPurchaseCost(invoice(8000), 0, 250)).toEqual({ centsPerUnit: 32, units: 250, amountCents: 8000 });
    expect(packagingPurchaseCost(invoice(8000, 250), 0, 1).centsPerUnit).toBe(32);
    expect(packagingPurchaseCost(invoice(16000, 2), 0, 250).centsPerUnit).toBe(32);
  });
  it('keeps fractional cents from the invoice total instead of rounding each sticker', () => {
    expect(packagingPurchaseCost(invoice(3457, 1000), 0, 1).centsPerUnit).toBe(3.457);
  });
  it('separates ingredients from packaging and counts a box and sticker once per dozen', () => {
    const cost = calculate(); expect(cost.complete).toBe(true);
    expect(cost.foodCents).toBe(576); expect(cost.packagingCents).toBe(36);
    expect(cost.totalCents).toBe(612); expect(cost.unitCents).toBe(51); expect(cost.dozenCents).toBe(612);
  });
  it('handles individual and half-dozen presentations without changing recipe costs', () => {
    expect(calculate({ ...presentation, pieces: 1 }).dozenCents).toBe(1008);
    expect(calculate({ ...presentation, pieces: 6 }).dozenCents).toBe(648);
  });
  it('supports material consumption per medialuna as well as per presentation', () => {
    const p = { ...presentation, lines: [{ materialId: 'sticker', quantity: .5, per: 'piece' as const }] };
    const result = presentationCost(p, catalog, [recipe], ingredients, foodLinks, sources, true);
    expect(result.packagingCents).toBe(24); expect(result.dozenCents).toBe(600);
  });
  it('does not declare an incomplete cost complete or count missing inputs as zero', () => {
    expect(calculate(presentation, catalog, sources.slice(1)).totalCents).toBeNull();
    expect(calculate(presentation, catalog, sources.slice(0, 2)).totalCents).toBeNull();
    expect(calculate(presentation, catalog, sources, false).totalCents).toBeNull();
    expect(calculate(presentation, { ...catalog, complete: false }).totalCents).toBeNull();
    expect(presentationCost(presentation, catalog, [], ingredients, foodLinks, sources, true).totalCents).toBeNull();
    expect(calculate({ ...presentation, pieces: 0 }).totalCents).toBeNull();
  });
  it('uses the most recent linked date and weights multiple purchases that day', () => {
    const extra = { sourceType: 'bill' as const, sourceId: 'more', invoice: invoice(16000, 2) };
    const links = [...catalog.links, { ...catalog.links[0], id: 'more-link', sourceId: 'more', unitsPerPurchaseUnit: 100 }];
    const latest = latestPackagingCost(packagingHistory('box', links, [...sources, extra]));
    expect(latest?.centsPerUnit).toBeCloseTo(24000 / 450);
    extra.invoice.date = '2026-09-02';
    expect(latestPackagingCost(packagingHistory('box', links, [...sources, extra]))?.centsPerUnit).toBe(80);
  });
  it('excludes invalid and removed source links rather than inventing costs', () => {
    expect(packagingHistory('box', [{ ...catalog.links[0], materialId: null }], sources)).toEqual([]);
    expect(packagingHistory('box', catalog.links, [])).toEqual([]);
    expect(invoiceCostSources({ entries: [], bills: [{ id: 'bad', direction: 'payable', cancelledAt: 1, invoice: sources[0].invoice } as never] })).toEqual([]);
    for (const units of [0, -1, 1.5, Infinity, 1000001]) expect(() => packagingPurchaseCost(invoice(8000), 0, units)).toThrow();
    expect(() => packagingPurchaseCost({ ...invoice(8000), currency: 'EUR' }, 0, 250)).toThrow();
    expect(() => packagingPurchaseCost({ ...invoice(8000), items: [{ ...invoice(8000).items[0], kind: 'charge' }] }, 0, 250)).toThrow();
  });
  it('validates saved presentation inputs and rejects duplicate materials', () => {
    expect(validatePackagingPresentation(presentation)).toMatchObject({ pieces: 12 });
    for (const change of [{ pieces: 1.5 }, { pieces: 0 }, { recipeId: '../x' }, { lines: [] }, { lines: [presentation.lines[0], presentation.lines[0]] }, { lines: [{ materialId: 'box', quantity: NaN, per: 'presentation' }] }, { lines: [{ materialId: 'box', quantity: 1, per: 'oops' }] }]) expect(() => validatePackagingPresentation({ ...presentation, ...change })).toThrow();
  });
});
