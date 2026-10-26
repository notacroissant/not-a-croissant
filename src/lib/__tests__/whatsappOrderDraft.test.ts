import { describe, it, expect } from 'vitest';
import { normalizeWhatsappDraft } from '../whatsappOrderDraft';
import { CATALOG } from '../catalog';
const original = 'Una docena de clásicas fresh y seis de jamón y queso para retirar';
const raw = { items: [{ productId: 'cf', units: 12, evidence: 'Una docena de clásicas fresh' }, { productId: 'jq', units: 6, evidence: 'seis de jamón y queso' }], date: null, fulfillment: 'pickup', warnings: [] };
describe('reviewable WhatsApp order draft', () => {
  it('converts physical pieces to catalog units, keeps date missing and never imports payment/price', () => {
    const result = normalizeWhatsappDraft({ ...raw, paid: true, priceCents: 1 }, CATALOG, original);
    expect(result.items.map(i => i.qty)).toEqual([1, 6]); expect(result.date).toBeNull();
    expect(result).not.toHaveProperty('paid'); expect(result).not.toHaveProperty('priceCents'); expect(result.warnings.join(' ')).toContain('Falta acordar la fecha');
  });
  it('rejects unknown products, fabricated evidence, duplicates and invalid dates', () => {
    for (const items of [[{ ...raw.items[0], productId: 'fake' }], [{ ...raw.items[0], evidence: 'inventado' }], [raw.items[0], raw.items[0]]]) expect(() => normalizeWhatsappDraft({ ...raw, items }, CATALOG, original)).toThrow();
    expect(() => normalizeWhatsappDraft({ ...raw, date: '2026-02-30' }, CATALOG, original)).toThrow();
  });
  it('does not silently round unsellable quantities or invent modality', () => {
    const result = normalizeWhatsappDraft({ ...raw, items: [{ ...raw.items[0], units: 5 }], fulfillment: null }, CATALOG, original);
    expect(result.items).toEqual([]); expect(result.fulfillment).toBeNull(); expect(result.warnings.join(' ')).toContain('5 piezas');
  });
});
